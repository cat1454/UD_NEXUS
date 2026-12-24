// Thẩm định hồ sơ theo cấp quản lý (A01, N14, ADR-44, T-432): cấp trên trực tiếp duyệt, Quản trị ĐHĐN duyệt
// khi không có cấp trên hoạt động hoặc hồ sơ chờ quá hạn.
import { ApiError, isUnitReviewOverdue } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { AdminOrganizerUnitDeps } from "./deps";

const STATUS_AFTER = {
  APPROVE: "APPROVED",
  REJECT: "REJECTED",
  NEEDS_INFO: "NEEDS_INFO",
} as const;

export interface UnitReview {
  readonly unitId: string;
  readonly decision: keyof typeof STATUS_AFTER;
  readonly reason: string;
  readonly correlationId: string;
}

export interface UnitReviewer {
  readonly userId: string;
  readonly systemRole: string;
  /** `null`: Quản trị ĐHĐN duyệt. Có giá trị: Chủ trì của đơn vị quản lý trực tiếp này duyệt. */
  readonly parentUnitId: string | null;
}

/** Cấp trên còn hoạt động: đã duyệt và còn Chủ trì dùng được tài khoản. */
async function hasActiveParent(
  tx: Prisma.TransactionClient,
  parentId: string | null,
): Promise<boolean> {
  if (parentId === null) return false;
  const count = await tx.organizerUnit.count({
    where: {
      id: parentId,
      status: "APPROVED",
      members: { some: { role: "LEAD", revokedAt: null, user: { accountStatus: "ACTIVE" } } },
    },
  });
  return count > 0;
}

/** Khóa hồ sơ rồi mới kiểm trạng thái, nên hai người duyệt cùng lúc chỉ một người thành công. */
export async function reviewOrganizerUnit(
  tx: Prisma.TransactionClient,
  deps: Pick<AdminOrganizerUnitDeps, "recordAudit" | "notifyReview">,
  reviewer: UnitReviewer,
  review: UnitReview,
  now: Date,
): Promise<void> {
  const { unitId, decision, reason, correlationId } = review;
  await tx.$queryRaw`SELECT id FROM organizer_units WHERE id = ${unitId}::uuid FOR UPDATE`;
  const current = await tx.organizerUnit.findUnique({
    where: { id: unitId },
    select: { status: true, contactUserId: true, parentId: true, submittedAt: true },
  });
  if (current === null) throw new ApiError("NOT_FOUND");
  if (reviewer.parentUnitId !== null && current.parentId !== reviewer.parentUnitId)
    throw new ApiError("NOT_FOUND");
  const members = await tx.organizerMember.findMany({
    where: { organizerUnitId: unitId, revokedAt: null },
    select: { userId: true },
    orderBy: { userId: "asc" },
  });
  const recipientIds = [
    ...new Set([current.contactUserId ?? [], ...members.map(({ userId }) => userId)].flat()),
  ];
  if (recipientIds.includes(reviewer.userId)) {
    throw new ApiError("FORBIDDEN", {
      message: "Bạn là đại diện hoặc thành viên của đơn vị này nên không được thẩm định.",
      hint: "Nhờ một người có quyền thẩm định khác xử lý hồ sơ.",
    });
  }
  if (current.status !== "PENDING") throw new ApiError("CONFLICT");
  if (
    reviewer.parentUnitId === null &&
    !isUnitReviewOverdue(current.submittedAt, now) &&
    (await hasActiveParent(tx, current.parentId))
  ) {
    throw new ApiError("CONFLICT", {
      message: "Hồ sơ đang chờ đơn vị quản lý trực tiếp thẩm định.",
      hint: "Quản trị viên Đại học Đà Nẵng thẩm định được khi hồ sơ chờ quá 7 ngày kể từ lần gửi gần nhất.",
    });
  }

  const afterStatus = STATUS_AFTER[decision];
  const changed = await tx.organizerUnit.updateMany({
    where: { id: unitId, status: "PENDING" },
    data: {
      status: afterStatus,
      reviewNote: reason,
      reviewedById: reviewer.userId,
      reviewedAt: now,
    },
  });
  if (changed.count !== 1) throw new ApiError("CONFLICT");
  const audit = await deps.recordAudit(tx, {
    actorId: reviewer.userId,
    actorRole: reviewer.systemRole,
    targetId: unitId,
    correlationId,
    decision,
    reason,
    beforeStatus: "PENDING",
    afterStatus,
    createdAt: now,
  });
  await deps.notifyReview(tx, {
    unitId,
    auditId: audit.id,
    decision,
    recipientIds,
    correlationId,
  });
}
