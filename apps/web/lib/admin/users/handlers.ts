import { ApiError, activeConsentFilter, pageMeta, toSkipTake } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import type { AdminUserDeps } from "./deps";
import type { listAdminUsersVerificationEndpoint, verifyAdminUserEndpoint } from "./endpoints";

const SELECT = {
  id: true,
  fullName: true,
  email: true,
  studentCode: true,
  identityVersion: true,
  adminRejectedVersion: true,
  verificationStatus: true,
  universityId: true,
  accountStatus: true,
  verifiedById: true,
  verifiedAt: true,
  createdAt: true,
  university: { select: { id: true, code: true, name: true, isActive: true } },
} as const satisfies Prisma.UserSelect;

export function createListAdminUsersVerificationHandler(
  deps: Pick<AdminUserDeps, "prisma" | "now">,
): ApiHandler<typeof listAdminUsersVerificationEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());
    const keyword = query.keyword === undefined ? undefined : escapeLikePattern(query.keyword);
    const where: Prisma.UserWhereInput = {
      systemRole: "STUDENT",
      anonymizedAt: null,
      AND: [
        { consentRecords: { some: activeConsentFilter("CORE_PROCESSING") } },
        { consentRecords: { some: activeConsentFilter("STUDENT_CODE") } },
      ],
      ...(query.verificationStatus === undefined
        ? {}
        : { verificationStatus: query.verificationStatus }),
      ...(query.universityId === undefined ? {} : { universityId: query.universityId }),
      ...(keyword === undefined
        ? {}
        : {
            OR: [
              { fullName: { contains: keyword, mode: "insensitive" } },
              { email: { contains: keyword, mode: "insensitive" } },
              { studentCode: { contains: keyword, mode: "insensitive" } },
            ],
          }),
    };
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        select: SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
      }),
      prisma.user.count({ where }),
    ]);
    return Response.json({
      data: rows.map(({ identityVersion, adminRejectedVersion, ...row }) => ({
        ...row,
        awaitingIdentityUpdate:
          row.verificationStatus === "UNVERIFIED" && adminRejectedVersion === identityVersion,
        verifiedAt: row.verifiedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      meta: pageMeta(query, total),
    });
  };
}

export function createVerifyAdminUserHandler(
  deps: AdminUserDeps,
): ApiHandler<typeof verifyAdminUserEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireAdminSession(prisma, request, now);
    const result = await prisma.$transaction(async (tx) => {
      await lockUserIdentityForUpdate(tx, params.userId);
      const user = await tx.user.findFirst({
        where: {
          id: params.userId,
          systemRole: "STUDENT",
          anonymizedAt: null,
          AND: [
            { consentRecords: { some: activeConsentFilter("CORE_PROCESSING") } },
            { consentRecords: { some: activeConsentFilter("STUDENT_CODE") } },
          ],
        },
        select: {
          id: true,
          systemRole: true,
          accountStatus: true,
          verificationStatus: true,
          universityId: true,
          studentCode: true,
          identityVersion: true,
          adminRejectedVersion: true,
          verifiedById: true,
          verifiedAt: true,
          university: { select: { isActive: true } },
        },
      });
      if (user === null) throw new ApiError("NOT_FOUND");
      if (user.verificationStatus !== "UNVERIFIED") {
        throw new ApiError("CONFLICT", {
          message: "Tài khoản này không còn ở trạng thái chưa xác minh.",
          hint: "Tải lại danh sách và kiểm tra trạng thái xác minh hiện tại.",
        });
      }

      if (user.adminRejectedVersion === user.identityVersion) {
        throw new ApiError("CONFLICT", {
          message: "Hồ sơ này đã bị từ chối xác minh.",
          hint: "Chỉ xét lại sau khi sinh viên thay đổi trường hoặc MSSV.",
        });
      }

      if (body.decision === "VERIFY") {
        if (user.accountStatus === "SUSPENDED") throw new ApiError("CONFLICT");
        if (
          user.universityId === null ||
          user.studentCode === null ||
          user.studentCode.trim() === ""
        ) {
          throw new ApiError("CONFLICT", {
            message: "Tài khoản chưa khai báo đủ trường và mã số sinh viên.",
            hint: "Yêu cầu sinh viên cập nhật trường và MSSV trong hồ sơ trước.",
          });
        }
        if (user.university?.isActive !== true) {
          throw new ApiError("CONFLICT", {
            message: "Trường khai báo đã ngừng hoạt động.",
            hint: "Yêu cầu sinh viên cập nhật trường đang hoạt động trong hồ sơ.",
          });
        }
      }

      const verified = body.decision === "VERIFY";
      const updated = await tx.user.updateMany({
        where: {
          id: user.id,
          systemRole: "STUDENT",
          verificationStatus: "UNVERIFIED",
          identityVersion: user.identityVersion,
          ...(verified ? { accountStatus: { not: "SUSPENDED" } } : {}),
          universityId: user.universityId,
          studentCode: user.studentCode,
          anonymizedAt: null,
        },
        data: verified
          ? {
              verificationStatus: "MANUALLY_VERIFIED",
              verifiedById: session.user.id,
              verifiedAt: now,
            }
          : { adminRejectedVersion: user.identityVersion },
      });
      if (updated.count !== 1) throw new ApiError("CONFLICT");

      const nextStatus = verified ? "MANUALLY_VERIFIED" : "UNVERIFIED";
      const reason = body.reason;
      const audit = await deps.recordAudit(tx, {
        actorId: session.user.id,
        action: verified ? "STUDENT_VERIFIED" : "STUDENT_VERIFICATION_REJECTED",
        targetId: user.id,
        correlationId,
        reason,
        beforeData: { universityId: user.universityId, verificationStatus: "UNVERIFIED" },
        afterData: {
          universityId: user.universityId,
          verificationStatus: nextStatus,
          verifiedById: verified ? session.user.id : user.verifiedById,
        },
        createdAt: now,
      });
      await deps.notifyStudent(tx, {
        userId: user.id,
        auditId: audit.id,
        decision: body.decision,
        reason,
        competitionTitle: null,
        correlationId,
      });

      return {
        userId: user.id,
        decision: body.decision,
        verificationStatus: nextStatus,
        reason,
        universityId: user.universityId,
        studentCode: user.studentCode,
        verifiedById: verified ? session.user.id : user.verifiedById,
        verifiedAt: verified ? now.toISOString() : (user.verifiedAt?.toISOString() ?? null),
      };
    });
    return Response.json(result);
  };
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
