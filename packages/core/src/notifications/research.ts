// Thông báo đề tài NCKH qua Outbox (R03, QT13, T-155).
import { buildNotifyEvent, type NotifyOutboxEvent } from "./event";

export interface ResearchInvitationExpiredInput {
  readonly projectId: string;
  readonly invitationId: string;
  readonly inviteeUserId: string;
  /** Số lần quyết định đã có của đề tài trước lượt gửi này; bảo đảm khóa chống trùng riêng cho từng vòng gửi lại. */
  readonly submissionRound: number;
}

/**
 * Báo sinh viên có lời mời PENDING rằng lời mời đã hết hiệu lực khi chủ nhiệm gửi thuyết minh (API-139, NCKH-TC-05).
 * Thuộc `ROLE_EVENTS` nên sinh viên nhận thông báo trong ứng dụng.
 */
export function buildResearchInvitationExpiredEvent(
  input: ResearchInvitationExpiredInput,
): NotifyOutboxEvent {
  if (!Number.isSafeInteger(input.submissionRound) || input.submissionRound < 0) {
    throw new RangeError("submissionRound phải là số nguyên không âm.");
  }
  return buildNotifyEvent({
    aggregateType: "RESEARCH_PROJECT",
    aggregateId: input.projectId,
    dedupeKey: `research-inv-exp:${input.invitationId}:r${input.submissionRound}`,
    type: "RESEARCH_INVITATION_EXPIRED",
    eventGroup: "ROLE_EVENTS",
    recipientIds: [input.inviteeUserId],
    title: "Lời mời tham gia đề tài NCKH đã hết hiệu lực",
    body: "Chủ nhiệm đã gửi thuyết minh nên lời mời đang chờ của bạn đã hết hiệu lực.",
    linkPath: "/research",
  });
}
