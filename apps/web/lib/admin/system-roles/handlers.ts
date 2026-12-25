// API-182 (T-434): cấp và thu hồi vai trò hệ thống. Mọi yêu cầu khác đọc `system_role` từ CSDL ở mỗi
// lần kiểm phiên nên thay đổi có hiệu lực ngay, không cần thu hồi phiên.
import {
  ApiError,
  buildStaffRoleRequestDecidedEvent,
  pageMeta,
  toSkipTake,
  type SystemRole,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  enqueueEvent,
  toAuditCorrelationId,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import { hasOpenStudentWork } from "@/lib/auth/staff-role";
import { getPrisma } from "@/lib/db";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";
import { closeTopicsOfFormerAdvisor } from "@/lib/research/close-topics";

import type { listSystemRolesEndpoint, updateSystemRoleEndpoint } from "./endpoints";

export interface SystemRoleDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

export const defaultSystemRoleDeps: SystemRoleDeps = { prisma: getPrisma, now: () => new Date() };

const SELECT = {
  id: true,
  fullName: true,
  email: true,
  systemRole: true,
  accountStatus: true,
  university: { select: { code: true, name: true } },
} as const satisfies Prisma.UserSelect;

export function createListSystemRolesHandler(
  deps: SystemRoleDeps,
): ApiHandler<typeof listSystemRolesEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());
    const keyword = query.keyword?.replace(/[\\%_]/g, "\\$&");
    const where: Prisma.UserWhereInput = {
      anonymizedAt: null,
      ...(query.systemRole === undefined ? {} : { systemRole: query.systemRole }),
      ...(keyword === undefined
        ? {}
        : {
            OR: [
              { fullName: { contains: keyword, mode: "insensitive" } },
              { email: { contains: keyword, mode: "insensitive" } },
            ],
          }),
    };
    const [data, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        select: SELECT,
        orderBy: [{ fullName: "asc" }, { id: "asc" }],
        ...toSkipTake(query),
      }),
      prisma.user.count({ where }),
    ]);
    return Response.json({ data, meta: pageMeta(query, total) });
  };
}

export function createUpdateSystemRoleHandler(
  deps: SystemRoleDeps,
): ApiHandler<typeof updateSystemRoleEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const actorId = (await requireAdminSession(prisma, request, now)).user.id;
    if (params.userId === actorId) {
      throw new ApiError("FORBIDDEN", {
        message: "Bạn không thể tự đổi vai trò của mình.",
        hint: "Nhờ một Quản trị viên Đại học Đà Nẵng khác thực hiện.",
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Khóa cả hai tài khoản theo thứ tự cố định để hai Quản trị viên đổi quyền của nhau không deadlock.
      for (const userId of [actorId, params.userId].sort()) {
        await lockUserIdentityForUpdate(tx, userId);
      }
      // Người gọi có thể vừa bị gỡ quyền hoặc khóa trong lúc chờ. Kiểm lại ở đây bảo đảm sau mỗi lần đổi
      // luôn còn ít nhất một Quản trị viên đang hoạt động: chính người gọi.
      const actor = await tx.user.findFirst({
        where: { id: actorId, systemRole: "ADMIN", accountStatus: "ACTIVE", anonymizedAt: null },
        select: { id: true },
      });
      if (actor === null) throw new ApiError("FORBIDDEN");

      const target = await tx.user.findFirst({
        where: { id: params.userId, anonymizedAt: null },
        select: { systemRole: true, accountStatus: true },
      });
      if (target === null) throw new ApiError("NOT_FOUND");
      if (target.systemRole === body.systemRole) {
        throw new ApiError("CONFLICT", {
          message: "Tài khoản đã có vai trò này.",
          hint: "Tải lại danh sách để xem vai trò hiện tại.",
        });
      }
      if (body.systemRole !== "STUDENT" && target.accountStatus === "SUSPENDED") {
        throw new ApiError("CONFLICT", {
          message: "Không cấp quyền cho tài khoản đang bị khóa.",
          hint: "Mở khóa tài khoản trước rồi thử lại.",
        });
      }
      await assertNoRoleBoundWork(tx, params.userId, target.systemRole as SystemRole);
      if (target.systemRole === "STAFF") {
        await closeTopicsOfFormerAdvisor(tx, { advisorId: params.userId, now, correlationId });
      }

      const user = await tx.user.update({
        where: { id: params.userId },
        data: { systemRole: body.systemRole },
        select: SELECT,
      });
      // Đã cấp quyền trực tiếp thì yêu cầu giảng viên đang chờ coi như được duyệt (ADR-57).
      if (body.systemRole !== "STUDENT") {
        const approved = await tx.staffRoleRequest.updateManyAndReturn({
          where: { userId: params.userId, status: "PENDING" },
          data: { status: "APPROVED", decidedById: actorId, decidedAt: now },
          select: { id: true },
        });
        // Quản trị viên không có khu Giảng viên nên chỉ báo khi được cấp STAFF.
        for (const { id: requestId } of body.systemRole === "STAFF" ? approved : []) {
          await enqueueEvent(tx, {
            ...buildStaffRoleRequestDecidedEvent({
              userId: params.userId,
              requestId,
              decision: "APPROVE",
              reason: body.reason,
            }),
            correlationId,
          });
        }
      }
      await appendAuditLog(tx, {
        actorId,
        actorRole: "ADMIN",
        action: "SYSTEM_ROLE_CHANGED",
        targetType: "USER",
        targetId: params.userId,
        reason: body.reason,
        correlationId: toAuditCorrelationId(correlationId),
        beforeData: { systemRole: target.systemRole },
        afterData: { systemRole: body.systemRole },
        createdAt: now,
      });
      return user;
    });
    return Response.json(updated);
  };
}

/** Chặn rời vai trò cũ khi còn việc chỉ vai trò đó được giữ: đội thi và đề tài (sinh viên), hướng dẫn (cán bộ). */
export async function assertNoRoleBoundWork(
  tx: Prisma.TransactionClient,
  userId: string,
  currentRole: SystemRole,
): Promise<void> {
  if (currentRole === "STUDENT") {
    if (await hasOpenStudentWork(tx, userId)) {
      throw new ApiError("CONFLICT", {
        message: "Sinh viên này còn đội thi hoặc đề tài NCKH đang hoạt động.",
        hint: "Rời đội, đóng đề tài trước, hoặc cấp quyền cho một tài khoản khác.",
      });
    }
  }
  if (currentRole === "STAFF") {
    const advising = await tx.researchProject.findFirst({
      where: { status: { not: "CLOSED" }, advisorId: userId },
      select: { id: true },
    });
    if (advising !== null) {
      throw new ApiError("CONFLICT", {
        message: "Cán bộ này đang hướng dẫn đề tài NCKH chưa đóng.",
        hint: "Đóng hoặc chuyển người hướng dẫn trước rồi thử lại.",
      });
    }
  }
}
