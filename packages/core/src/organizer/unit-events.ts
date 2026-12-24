// Thông báo của luồng duyệt hồ sơ đơn vị (A01, ADR-55, T-543), dùng chung cho Web và Worker.
import { buildNotifyEvent } from "../notifications/event";
import { formatNotificationTime } from "../notifications/time";
import { UNIT_AUTO_APPROVE_DAYS, unitAutoApproveAt } from "./unit-tree";

export const UNIT_REVIEW_DECISIONS = ["APPROVE", "REJECT", "NEEDS_INFO"] as const;
export type UnitReviewDecision = (typeof UNIT_REVIEW_DECISIONS)[number];

const DECISION_TEXT: Readonly<Record<UnitReviewDecision, string>> = {
  APPROVE: "đã được duyệt",
  REJECT: "đã bị từ chối",
  NEEDS_INFO: "cần bổ sung thông tin",
};

const COMMON = {
  aggregateType: "ORGANIZER_UNIT",
  type: "ORGANIZER_UNIT_UPDATED",
  eventGroup: "ROLE_EVENTS",
} as const;

const childUnitsPath = (parentUnitId: string) => `/organizer/units/${parentUnitId}/child-units`;

/** Gửi đại diện và thành viên của đơn vị nộp hồ sơ. */
export function buildUnitReviewedEvent(input: {
  readonly unitId: string;
  readonly auditId: bigint;
  readonly decision: UnitReviewDecision;
  readonly recipientIds: readonly string[];
}) {
  return buildNotifyEvent({
    ...COMMON,
    aggregateId: input.unitId,
    dedupeKey: `organizer-unit-review:${input.auditId}`,
    recipientIds: [...input.recipientIds],
    title: "Hồ sơ đơn vị tổ chức đã được thẩm định",
    body: `Hồ sơ đơn vị tổ chức ${DECISION_TEXT[input.decision]}. Mở trang Đơn vị tổ chức để xem kết quả.`,
    linkPath: "/organizer/units/new",
  });
}

export const UNIT_AUTO_APPROVE_REASON = `Hệ thống tự duyệt vì hồ sơ chờ quá ${UNIT_AUTO_APPROVE_DAYS} ngày.`;

interface ParentLeadNotice {
  readonly unitId: string;
  readonly unitName: string;
  readonly parentUnitId: string;
  readonly recipientIds: readonly string[];
}

/** Báo Chủ trì cấp trên biết hồ sơ đã được hệ thống duyệt thay họ. */
export function buildUnitAutoApprovedEvent(input: ParentLeadNotice & { readonly auditId: bigint }) {
  return buildNotifyEvent({
    ...COMMON,
    aggregateId: input.unitId,
    dedupeKey: `organizer-unit-auto-approved:${input.auditId}`,
    recipientIds: [...input.recipientIds],
    title: "Hệ thống đã tự duyệt một đơn vị trực thuộc",
    body: `${input.unitName} được tự duyệt vì hồ sơ chờ quá ${UNIT_AUTO_APPROVE_DAYS} ngày.`,
    linkPath: childUnitsPath(input.parentUnitId),
  });
}

/** Khóa chống trùng theo đơn vị và lần gửi, nên gửi lại hồ sơ thì được nhắc lại. */
export function buildUnitReviewReminderEvent(
  input: ParentLeadNotice & { readonly submittedAt: Date },
) {
  const deadline = formatNotificationTime(unitAutoApproveAt(input.submittedAt));
  return buildNotifyEvent({
    ...COMMON,
    aggregateId: input.unitId,
    dedupeKey: `unit-review-reminder:${input.unitId}:${input.submittedAt.getTime()}`,
    recipientIds: [...input.recipientIds],
    title: "Hồ sơ đơn vị trực thuộc sắp hết hạn duyệt",
    body: `${input.unitName} đang chờ bạn duyệt. Sau ${deadline}, hệ thống sẽ tự duyệt hồ sơ này.`,
    linkPath: childUnitsPath(input.parentUnitId),
  });
}
