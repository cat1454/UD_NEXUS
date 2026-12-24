// Ghi quyết định duyệt hồ sơ đơn vị tổ chức (A01, N14, QT2, ADR-55, T-543). Web dùng khi cấp trên duyệt tay,
// Worker dùng khi hồ sơ quá hạn, để hai đường ghi trạng thái và nhật ký giống hệt nhau. Thông báo dựng bằng
// `buildUnitReviewedEvent` của @ud-nexus/core ở nơi gọi, vì gói này không phụ thuộc core.
import { appendAuditLog, toAuditCorrelationId } from "./audit-log";
import type { Prisma } from "./generated/prisma/client";

const STATUS_AFTER = {
  APPROVE: "APPROVED",
  REJECT: "REJECTED",
  NEEDS_INFO: "NEEDS_INFO",
} as const;

const SYSTEM_ROLE = "SYSTEM";

export interface UnitReviewRecord {
  readonly unitId: string;
  readonly decision: keyof typeof STATUS_AFTER;
  readonly reason: string;
  /** `null`: hệ thống tự duyệt. */
  readonly actor: { readonly id: string; readonly role: string } | null;
  readonly correlationId: string | null;
  readonly now: Date;
}

/** Người đại diện và mọi thành viên còn hiệu lực của đơn vị nộp hồ sơ. */
export async function findUnitRecipientIds(
  tx: Prisma.TransactionClient,
  unitId: string,
): Promise<string[]> {
  const unit = await tx.organizerUnit.findUniqueOrThrow({
    where: { id: unitId },
    select: {
      contactUserId: true,
      members: { where: { revokedAt: null }, select: { userId: true }, orderBy: { userId: "asc" } },
    },
  });
  const memberIds = unit.members.map(({ userId }) => userId);
  return [...new Set(unit.contactUserId === null ? memberIds : [unit.contactUserId, ...memberIds])];
}

export async function findUnitLeadIds(
  tx: Prisma.TransactionClient,
  unitId: string,
): Promise<string[]> {
  const leads = await tx.organizerMember.findMany({
    where: { organizerUnitId: unitId, role: "LEAD", revokedAt: null },
    select: { userId: true },
    orderBy: { userId: "asc" },
  });
  return leads.map(({ userId }) => userId);
}

/**
 * Chỉ ghi khi hồ sơ còn `PENDING`, nên nhiều lượt cùng lúc chỉ một lượt thành công. Trả mã nhật ký vừa
 * ghi, hoặc `null` khi hồ sơ đã được quyết định.
 */
export async function recordUnitReview(
  tx: Prisma.TransactionClient,
  review: UnitReviewRecord,
): Promise<bigint | null> {
  const { unitId, decision, reason, actor, now } = review;
  const status = STATUS_AFTER[decision];
  const { count } = await tx.organizerUnit.updateMany({
    where: { id: unitId, status: "PENDING" },
    data: { status, reviewNote: reason, reviewedById: actor?.id ?? null, reviewedAt: now },
  });
  if (count !== 1) return null;
  const { id: auditId } = await appendAuditLog(tx, {
    actorId: actor?.id ?? null,
    actorRole: actor?.role ?? SYSTEM_ROLE,
    action: `ORGANIZER_UNIT_${status}`,
    targetType: "ORGANIZER_UNIT",
    targetId: unitId,
    reason,
    correlationId: toAuditCorrelationId(review.correlationId),
    beforeData: { status: "PENDING" },
    afterData: { status },
    createdAt: now,
  });
  return auditId;
}

export interface LockedPendingUnit {
  readonly id: string;
  readonly name: string;
  readonly parentId: string;
  readonly submittedAt: Date;
}

/**
 * Khóa cấp trên trước rồi tới hồ sơ, cùng thứ tự với duyệt tay và tạm dừng đơn vị. `null` khi hồ sơ không
 * còn ở diện tự duyệt: đã quyết định, đổi cấp trên, hoặc cấp trên đang tạm dừng.
 */
export async function lockPendingChildUnit(
  tx: Prisma.TransactionClient,
  unitId: string,
  parentId: string,
): Promise<LockedPendingUnit | null> {
  const parents = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM organizer_units
    WHERE id = ${parentId}::uuid AND status = 'APPROVED' AND suspended_at IS NULL
    FOR SHARE`;
  if (parents.length === 0) return null;
  const [unit] = await tx.$queryRaw<LockedPendingUnit[]>`
    SELECT id::text AS id, name, parent_id::text AS "parentId", submitted_at AS "submittedAt"
    FROM organizer_units
    WHERE id = ${unitId}::uuid AND parent_id = ${parentId}::uuid AND status = 'PENDING'
    FOR UPDATE`;
  return unit ?? null;
}
