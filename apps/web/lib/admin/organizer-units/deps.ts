import { appendAuditLog, enqueueEvent, toAuditCorrelationId, type Prisma } from "@ud-nexus/db";
import { buildNotifyEvent } from "@ud-nexus/core";

import { getPrisma } from "@/lib/db";

export interface OrganizerUnitReviewAuditEntry {
  readonly actorId: string;
  readonly actorRole: string;
  readonly targetId: string;
  readonly correlationId: string;
  readonly decision: "APPROVE" | "REJECT" | "NEEDS_INFO";
  readonly reason: string | null;
  readonly beforeStatus: "PENDING";
  readonly afterStatus: "APPROVED" | "REJECTED" | "NEEDS_INFO";
  readonly createdAt: Date;
}

export type OrganizerUnitReviewAuditRecorder = (
  tx: Prisma.TransactionClient,
  entry: OrganizerUnitReviewAuditEntry,
) => Promise<{ readonly id: bigint }>;

export async function recordOrganizerUnitReviewAudit(
  tx: Prisma.TransactionClient,
  entry: OrganizerUnitReviewAuditEntry,
) {
  const row = await appendAuditLog(tx, {
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    action: `ORGANIZER_UNIT_${entry.afterStatus}`,
    targetType: "ORGANIZER_UNIT",
    targetId: entry.targetId,
    reason: entry.reason,
    correlationId: toAuditCorrelationId(entry.correlationId),
    beforeData: { status: entry.beforeStatus },
    afterData: { status: entry.afterStatus },
    createdAt: entry.createdAt,
  });
  return { id: row.id };
}

export async function notifyOrganizerUnitReview(
  tx: Prisma.TransactionClient,
  input: {
    readonly unitId: string;
    readonly auditId: bigint;
    readonly decision: "APPROVE" | "REJECT" | "NEEDS_INFO";
    readonly recipientIds: readonly string[];
    readonly correlationId: string;
  },
) {
  if (input.recipientIds.length === 0) return;
  const unitStatus =
    input.decision === "APPROVE"
      ? "APPROVED"
      : input.decision === "REJECT"
        ? "REJECTED"
        : "NEEDS_INFO";
  await enqueueEvent(tx, {
    ...buildNotifyEvent({
      aggregateType: "ORGANIZER_UNIT",
      aggregateId: input.unitId,
      dedupeKey: `organizer-unit-review:${input.auditId}`,
      type: "ORGANIZER_UNIT_UPDATED",
      eventGroup: "ROLE_EVENTS",
      recipientIds: [...input.recipientIds],
      title: "Hồ sơ đơn vị tổ chức đã được thẩm định",
      body: `Hồ sơ đơn vị tổ chức đã chuyển sang trạng thái ${unitStatus}. Mở trang đơn vị để xem kết quả.`,
      linkPath: "/organizer/units",
    }),
    correlationId: input.correlationId,
  });
}

export const defaultAdminOrganizerUnitDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  recordAudit: recordOrganizerUnitReviewAudit,
  notifyReview: notifyOrganizerUnitReview,
};

export type AdminOrganizerUnitDeps = typeof defaultAdminOrganizerUnitDeps;
