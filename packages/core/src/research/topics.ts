// Đề tài gợi ý của giảng viên và đơn ứng tuyển của sinh viên (ADR-58).
export const RESEARCH_TOPIC_STATUSES = ["OPEN", "CLOSED"] as const;
export type ResearchTopicStatus = (typeof RESEARCH_TOPIC_STATUSES)[number];

export const RESEARCH_TOPIC_APPLICATION_STATUSES = [
  "PENDING",
  "ACCEPTED",
  "DECLINED",
  "WITHDRAWN",
] as const;
export type ResearchTopicApplicationStatus = (typeof RESEARCH_TOPIC_APPLICATION_STATUSES)[number];

export const RESEARCH_TOPIC_MESSAGE_MAX_LENGTH = 1_000;
export const RESEARCH_TOPIC_REASON_MAX_LENGTH = 500;

/** Lý do ghi vào các đơn còn chờ khi đề tài gợi ý đóng lại. */
export const RESEARCH_TOPIC_CLOSED_REASONS = {
  TAKEN: "Giảng viên đã nhận sinh viên khác cho đề tài này.",
  CLOSED: "Giảng viên đã đóng đề tài gợi ý này.",
  ADVISOR_LEFT: "Người đăng không còn là giảng viên trên hệ thống.",
} as const;
