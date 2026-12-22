// Thông báo của đội thi (U06, T-022). Nơi gọi ghi sự kiện trong cùng giao dịch gia nhập đội.
import { buildNotifyEvent, type NotifyOutboxEvent } from "./event";

export interface TeamMemberJoinedInput {
  readonly teamId: string;
  /** `team_members.id` của lần gia nhập này; rời đội rồi vào lại là một dòng mới. */
  readonly membershipId: string;
  readonly leaderUserId: string;
}

/**
 * Báo Trưởng nhóm có thành viên mới (API-24, API-25). Thuộc `ROLE_EVENTS` nên Trưởng nhóm là sinh viên
 * chỉ nhận trong ứng dụng (xem `deliveryChannels`).
 */
export function buildTeamMemberJoinedEvent(input: TeamMemberJoinedInput): NotifyOutboxEvent {
  return buildNotifyEvent({
    aggregateType: "TEAM",
    aggregateId: input.teamId,
    dedupeKey: `team-joined:${input.membershipId}`,
    type: "TEAM_MEMBER_JOINED",
    eventGroup: "ROLE_EVENTS",
    recipientIds: [input.leaderUserId],
    title: "Đội của bạn có thành viên mới",
    body: "Mở trang đội để xem danh sách thành viên.",
    linkPath: `/teams/${input.teamId}`,
  });
}

export interface TeamCreatedFromContactInput {
  readonly teamId: string;
  /** Người được thêm vào đội; người bấm lập đội không cần thông báo. */
  readonly memberUserId: string;
}

/** API-68 (N07, T-123): báo cho liên hệ biết đã được thêm vào đội vừa lập. */
export function buildTeamCreatedFromContactEvent(
  input: TeamCreatedFromContactInput,
): NotifyOutboxEvent {
  return buildNotifyEvent({
    aggregateType: "TEAM",
    aggregateId: input.teamId,
    dedupeKey: `team-from-contact:${input.teamId}`,
    type: "TEAM_CREATED_FROM_CONTACT",
    eventGroup: "ROLE_EVENTS",
    recipientIds: [input.memberUserId],
    title: "Bạn đã được thêm vào một đội mới",
    body: "Liên hệ của bạn trên Bảng tin vừa lập đội cùng bạn. Mở trang đội để xem.",
    linkPath: `/teams/${input.teamId}`,
  });
}
