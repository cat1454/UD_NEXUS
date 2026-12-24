// Quản trị ĐHĐN tạm dừng và mở lại đơn vị tổ chức (A01, ADR-55, API-207). Không đổi `status`.
import { ApiError, buildNotifyEvent } from "@ud-nexus/core";
import { enqueueEvent, type Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";

import { recordUnitAudit, type AdminUnitAction } from "./audit";
import type { AdminOrganizerUnitDeps } from "./deps";
import type { suspendOrganizerUnitEndpoint } from "./endpoints";
import { readAdminUnit } from "./view";

interface SuspensionChange {
  readonly unitId: string;
  readonly suspended: boolean;
  readonly reason: string;
}

async function assertCanChange(
  tx: Prisma.TransactionClient,
  { unitId, suspended }: SuspensionChange,
): Promise<void> {
  const [unit] = await tx.$queryRaw<{ status: string; suspendedAt: Date | null }[]>`
    SELECT status, suspended_at AS "suspendedAt"
    FROM organizer_units WHERE id = ${unitId}::uuid FOR UPDATE`;
  if (unit === undefined) throw new ApiError("NOT_FOUND");
  if (unit.status !== "APPROVED")
    throw new ApiError("CONFLICT", { message: "Chỉ tạm dừng được đơn vị đã duyệt." });
  if ((unit.suspendedAt !== null) === suspended)
    throw new ApiError("CONFLICT", {
      message: suspended ? "Đơn vị đang bị tạm dừng." : "Đơn vị đang hoạt động.",
      hint: "Tải lại danh sách để xem trạng thái mới nhất.",
    });
}

async function applyChange(
  tx: Prisma.TransactionClient,
  { unitId, suspended, reason }: SuspensionChange,
  { actor, now }: AdminUnitAction,
): Promise<void> {
  await tx.organizerUnit.update({
    where: { id: unitId },
    data: suspended
      ? { suspendedAt: now, suspendedReason: reason, suspendedById: actor.id }
      : { suspendedAt: null, suspendedReason: null, suspendedById: null },
  });
  if (suspended) return;
  // Cấp trên không duyệt được trong lúc tạm dừng, nên hạn tự duyệt của cấp dưới tính lại từ đầu.
  await tx.organizerUnit.updateMany({
    where: { parentId: unitId, status: "PENDING" },
    data: { submittedAt: now },
  });
}

async function notifyMembers(
  tx: Prisma.TransactionClient,
  { unitId, suspended, reason }: SuspensionChange,
  auditId: bigint,
  correlationId: string,
): Promise<void> {
  const [unit, members] = [
    await tx.organizerUnit.findUniqueOrThrow({ where: { id: unitId }, select: { name: true } }),
    await tx.organizerMember.findMany({
      where: { organizerUnitId: unitId, revokedAt: null },
      select: { userId: true },
      orderBy: { userId: "asc" },
    }),
  ];
  if (members.length === 0) return;
  await enqueueEvent(tx, {
    ...buildNotifyEvent({
      aggregateType: "ORGANIZER_UNIT",
      aggregateId: unitId,
      dedupeKey: `organizer-unit-suspension:${auditId}`,
      type: "ORGANIZER_UNIT_UPDATED",
      eventGroup: "ROLE_EVENTS",
      recipientIds: members.map(({ userId }) => userId),
      title: suspended ? "Đơn vị tổ chức bị tạm dừng" : "Đơn vị tổ chức được mở lại",
      body: `${unit.name}. Lý do: ${reason}`,
      linkPath: "/organizer/units/new",
    }),
    correlationId,
  });
}

export function createSuspendOrganizerUnitHandler(
  deps: Pick<AdminOrganizerUnitDeps, "prisma" | "now">,
): ApiHandler<typeof suspendOrganizerUnitEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { user } = await requireAdminSession(prisma, request, now);
    const change: SuspensionChange = { unitId: params.unitId, ...body };
    const action: AdminUnitAction = { actor: user, correlationId, now };
    const unit = await prisma.$transaction(async (tx) => {
      await assertCanChange(tx, change);
      await applyChange(tx, change, action);
      const audit = await recordUnitAudit(tx, action, {
        action: change.suspended ? "ORGANIZER_UNIT_SUSPENDED" : "ORGANIZER_UNIT_REOPENED",
        unitId: change.unitId,
        reason: change.reason,
        beforeData: { suspended: !change.suspended },
        afterData: { suspended: change.suspended },
      });
      await notifyMembers(tx, change, audit.id, correlationId);
      return readAdminUnit(tx, change.unitId, now);
    });
    return Response.json(unit);
  };
}
