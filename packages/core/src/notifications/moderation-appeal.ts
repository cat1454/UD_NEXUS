// Thông báo kết quả khiếu nại cho người bị xử lý (API-126-PATCH, QT11).
import { buildNotifyEvent, type NotifyOutboxEvent } from "./event";

export interface ModerationAppealDecidedInput {
  readonly appealId: string;
  readonly userId: string;
  readonly decision: "ACCEPT" | "REJECT";
  /** Nội dung bị gỡ đã hiện lại cùng quyết định này. */
  readonly contentRestored: boolean;
}

/** Lý do quyết định chỉ Quản trị viên đọc nên không gửi kèm. */
export function buildModerationAppealDecidedEvent(
  input: ModerationAppealDecidedInput,
): NotifyOutboxEvent {
  const content =
    input.decision === "ACCEPT"
      ? {
          type: "MODERATION_APPEAL_ACCEPTED",
          title: "Khiếu nại của bạn được chấp nhận",
          body: input.contentRestored
            ? "Quyết định xử lý đã được thu hồi và nội dung của bạn đã hiện lại."
            : "Quyết định xử lý đã được thu hồi.",
        }
      : {
          type: "MODERATION_APPEAL_REJECTED",
          title: "Khiếu nại của bạn bị từ chối",
          body: "Quyết định xử lý giữ nguyên hiệu lực.",
        };
  return buildNotifyEvent({
    aggregateType: "APPEAL",
    aggregateId: input.appealId,
    dedupeKey: `moderation-appeal:${input.appealId}`,
    eventGroup: "ROLE_EVENTS",
    recipientIds: [input.userId],
    linkPath: "/me/appeals",
    ...content,
  });
}
