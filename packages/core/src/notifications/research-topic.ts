// Thông báo của đề tài gợi ý qua Outbox (ADR-58).
import { buildNotifyEvent, type NotifyOutboxEvent } from "./event";

export type ResearchTopicNotice =
  | { readonly kind: "APPLIED" }
  | { readonly kind: "ACCEPTED"; readonly projectId: string }
  | { readonly kind: "DECLINED" };

// Lời nhắn và lý do chỉ đọc trong ứng dụng, không đưa vào thư.
const COPY = {
  APPLIED: {
    title: "Có sinh viên ứng tuyển đề tài gợi ý của bạn",
    next: "Mở danh sách để đọc lời nhắn và trả lời.",
  },
  ACCEPTED: {
    title: "Giảng viên đã nhận bạn làm đề tài",
    next: "Hệ thống đã tạo bản nháp do bạn làm chủ nhiệm. Mở để hoàn thiện thuyết minh.",
  },
  DECLINED: {
    title: "Đơn ứng tuyển đề tài chưa được nhận",
    next: "Mở để xem lý do và tìm đề tài khác.",
  },
} as const;

export function buildResearchTopicEvent(
  input: ResearchTopicNotice & {
    readonly topicId: string;
    readonly topicTitle: string;
    readonly applicationId: string;
    readonly recipientId: string;
  },
): NotifyOutboxEvent {
  const { title, next } = COPY[input.kind];
  const linkPath = {
    APPLIED: "/lecturer/topics",
    ACCEPTED: `/research/${input.kind === "ACCEPTED" ? input.projectId : ""}`,
    DECLINED: "/research/topics?scope=applied",
  }[input.kind];
  return buildNotifyEvent({
    aggregateType: "RESEARCH_TOPIC",
    aggregateId: input.topicId,
    dedupeKey: `rt:${input.kind}:${input.applicationId}`,
    type: `RESEARCH_TOPIC_${input.kind}`,
    eventGroup: "ROLE_EVENTS",
    recipientIds: [input.recipientId],
    title,
    body: `Đề tài “${input.topicTitle}”. ${next}`,
    linkPath,
  });
}
