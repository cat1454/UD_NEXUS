// Chủ trì của đơn vị quản lý trực tiếp thẩm định hồ sơ (A01, N14, ADR-44, ADR-55). Quản trị ĐHĐN không duyệt.
import { ApiError, buildUnitReviewedEvent, type UnitReviewDecision } from "@ud-nexus/core";
import { enqueueEvent, findUnitRecipientIds, type Prisma } from "@ud-nexus/db";

import type { ChildUnitDeps } from "./deps";

export interface ChildUnitReview {
  readonly unitId: string;
  readonly parentUnitId: string;
  readonly reviewer: { readonly id: string; readonly systemRole: string };
  readonly decision: UnitReviewDecision;
  readonly reason: string;
  readonly correlationId: string;
  readonly now: Date;
}

/** Khóa hồ sơ rồi mới kiểm trạng thái, nên hai người duyệt cùng lúc chỉ một người thành công. */
export async function reviewChildUnit(
  tx: Prisma.TransactionClient,
  recordReview: ChildUnitDeps["recordReview"],
  review: ChildUnitReview,
): Promise<void> {
  const { unitId, parentUnitId, reviewer, ...decision } = review;
  const [unit] = await tx.$queryRaw<{ parentId: string | null }[]>`
    SELECT parent_id::text AS "parentId"
    FROM organizer_units WHERE id = ${unitId}::uuid FOR UPDATE`;
  if (unit === undefined || unit.parentId !== parentUnitId) throw new ApiError("NOT_FOUND");
  const recipientIds = await findUnitRecipientIds(tx, unitId);
  if (recipientIds.includes(reviewer.id)) {
    throw new ApiError("FORBIDDEN", {
      message: "Bạn là đại diện hoặc thành viên của đơn vị này nên không được thẩm định.",
      hint: "Nhờ một người có quyền thẩm định khác xử lý hồ sơ.",
    });
  }
  const auditId = await recordReview(tx, {
    ...decision,
    unitId,
    actor: { id: reviewer.id, role: reviewer.systemRole },
  });
  if (auditId === null) throw new ApiError("CONFLICT");
  if (recipientIds.length === 0) return;
  await enqueueEvent(tx, {
    ...buildUnitReviewedEvent({ unitId, auditId, decision: review.decision, recipientIds }),
    correlationId: review.correlationId,
  });
}
