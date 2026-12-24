// API-206, API-207 (ADR-57): Quản trị viên duyệt yêu cầu vai trò Cán bộ, giảng viên.
import { ApiError, buildStaffRoleRequestDecidedEvent, pageMeta, toSkipTake } from "@ud-nexus/core";
import { appendAuditLog, enqueueEvent, toAuditCorrelationId, type Prisma } from "@ud-nexus/db";

import { assertNoRoleBoundWork, type SystemRoleDeps } from "@/lib/admin/system-roles/handlers";
import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import type {
  StaffRoleRequestItem,
  decideStaffRoleRequestEndpoint,
  listStaffRoleRequestsEndpoint,
} from "./endpoints";

const SELECT = {
  id: true,
  status: true,
  createdAt: true,
  decidedAt: true,
  decisionReason: true,
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      schoolEmail: true,
      university: { select: { code: true, name: true } },
    },
  },
} as const satisfies Prisma.StaffRoleRequestSelect;

type Row = Prisma.StaffRoleRequestGetPayload<{ select: typeof SELECT }>;

function toItem(row: Row): StaffRoleRequestItem {
  return {
    ...row,
    status: row.status as StaffRoleRequestItem["status"],
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

export function createListStaffRoleRequestsHandler(
  deps: SystemRoleDeps,
): ApiHandler<typeof listStaffRoleRequestsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());
    const where = { status: query.status, user: { anonymizedAt: null } };
    const [rows, total] = await prisma.$transaction([
      prisma.staffRoleRequest.findMany({
        where,
        select: SELECT,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        ...toSkipTake(query),
      }),
      prisma.staffRoleRequest.count({ where }),
    ]);
    return Response.json({ data: rows.map(toItem), meta: pageMeta(query, total) });
  };
}

export function createDecideStaffRoleRequestHandler(
  deps: SystemRoleDeps,
): ApiHandler<typeof decideStaffRoleRequestEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const actorId = (await requireAdminSession(prisma, request, now)).user.id;
    const found = await prisma.staffRoleRequest.findFirst({
      where: { id: params.requestId, user: { anonymizedAt: null } },
      select: { userId: true },
    });
    if (found === null) throw new ApiError("NOT_FOUND");
    const { userId } = found;

    const updated = await prisma.$transaction(async (tx) => {
      // Cùng thứ tự khóa với API-182 để hai Quản trị viên thao tác song song không deadlock.
      for (const id of [actorId, userId].sort()) await lockUserIdentityForUpdate(tx, id);
      const actor = await tx.user.findFirst({
        where: { id: actorId, systemRole: "ADMIN", accountStatus: "ACTIVE", anonymizedAt: null },
        select: { id: true },
      });
      if (actor === null) throw new ApiError("FORBIDDEN");

      const current = await tx.staffRoleRequest.findUniqueOrThrow({
        where: { id: params.requestId },
        select: {
          status: true,
          user: { select: { systemRole: true, accountStatus: true, anonymizedAt: true } },
        },
      });
      if (current.user.anonymizedAt !== null) throw new ApiError("NOT_FOUND");
      if (current.status !== "PENDING") {
        throw new ApiError("CONFLICT", {
          message: "Yêu cầu này đã được xử lý.",
          hint: "Tải lại danh sách để xem kết quả mới nhất.",
        });
      }

      if (body.decision === "APPROVE") {
        if (current.user.accountStatus === "SUSPENDED") {
          throw new ApiError("CONFLICT", {
            message: "Không cấp quyền cho tài khoản đang bị khóa.",
            hint: "Mở khóa tài khoản trước rồi thử lại.",
          });
        }
        // Vai trò khác STUDENT nghĩa là đã được cấp quyền bằng đường khác; không hạ ADMIN xuống STAFF.
        if (current.user.systemRole === "STUDENT") {
          await assertNoRoleBoundWork(tx, userId, "STUDENT");
          await tx.user.update({ where: { id: userId }, data: { systemRole: "STAFF" } });
          await appendAuditLog(tx, {
            actorId,
            actorRole: "ADMIN",
            action: "SYSTEM_ROLE_CHANGED",
            targetType: "USER",
            targetId: userId,
            reason: body.reason,
            correlationId: toAuditCorrelationId(correlationId),
            beforeData: { systemRole: "STUDENT" },
            afterData: { systemRole: "STAFF" },
            createdAt: now,
          });
        }
      }
      // Cùng giao dịch: quyết định được lưu thì người gửi chắc chắn được báo.
      await enqueueEvent(tx, {
        ...buildStaffRoleRequestDecidedEvent({
          userId,
          requestId: params.requestId,
          decision: body.decision,
          reason: body.reason,
        }),
        correlationId,
      });
      return tx.staffRoleRequest.update({
        where: { id: params.requestId },
        data: {
          status: body.decision === "APPROVE" ? "APPROVED" : "REJECTED",
          decisionReason: body.reason,
          decidedById: actorId,
          decidedAt: now,
        },
        select: SELECT,
      });
    });
    return Response.json(toItem(updated));
  };
}
