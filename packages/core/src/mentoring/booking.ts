// Quy tắc đặt và hủy lịch cố vấn (U09, QT9, T-094). BOOKED và DONE đều tính vào hạn mức, chỉ
// CANCELLED trả lại lượt và giải phóng khung giờ.
import { buildNotifyEvent, type NotifyOutboxEvent } from "../notifications/event";

export const ACTIVE_MENTOR_BOOKING_STATUSES = ["BOOKED", "DONE"] as const;

export interface MentorSessionQuota {
  readonly maxSessions: number;
  readonly usedSessions: number;
  readonly remainingSessions: number;
}

/** Hạn mức của một đội trong một vòng. `used` có thể vượt `max` khi BTC hạ hạn mức sau khi đội đã đặt. */
export function mentorSessionQuota(maxSessions: number, usedSessions: number): MentorSessionQuota {
  return {
    maxSessions,
    usedSessions,
    remainingSessions: Math.max(0, maxSessions - usedSessions),
  };
}

export type MentorBookingCancelDecision = "CANCEL" | "ALREADY_CANCELLED" | "DONE" | "STARTED";

/**
 * Chỉ hủy được lịch BOOKED trước giờ bắt đầu. Buổi đã diễn ra phải giữ lại vì là căn cứ chặn Cố vấn
 * chấm chính đội mình từng cố vấn (QT9).
 */
export function decideMentorBookingCancel(
  booking: { readonly status: string; readonly startsAt: Date },
  now: Date,
): MentorBookingCancelDecision {
  if (booking.status === "CANCELLED") return "ALREADY_CANCELLED";
  if (booking.status === "DONE") return "DONE";
  return booking.startsAt.getTime() <= now.getTime() ? "STARTED" : "CANCEL";
}

export interface MentorSessionTime {
  readonly startsAt: Date;
  readonly endsAt: Date;
}

/** Hai buổi giao nhau. Buổi sau bắt đầu đúng lúc buổi trước kết thúc thì không trùng. */
export function isMentorSessionOverlapping(a: MentorSessionTime, b: MentorSessionTime): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/** Nhắc một lần trước giờ hẹn. Lịch đặt trong khoảng này không nhắc vì vừa có thông báo đặt lịch. */
export const MENTOR_REMINDER_LEAD_MS = 60 * 60 * 1000;

export interface MentorBookingNotice {
  readonly bookingId: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly mentorId: string;
  readonly memberIds: readonly string[];
  readonly startsAt: Date;
}

const sessionTime = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Asia/Ho_Chi_Minh",
});

/** Báo cho cả đội và Cố vấn khi lịch được đặt hoặc hủy. Không đưa liên kết họp vào thông báo. */
export function buildMentorBookingEvents(
  kind: "BOOKED" | "CANCELLED",
  notice: MentorBookingNotice,
): readonly NotifyOutboxEvent[] {
  const verb = kind === "BOOKED" ? "đặt" : "hủy";
  const at = `${sessionTime.format(notice.startsAt)} (GMT+7)`;
  const common = {
    aggregateType: "TEAM",
    aggregateId: notice.teamId,
    type: `MENTOR_BOOKING_${kind}`,
    eventGroup: "ROLE_EVENTS" as const,
  };
  const key = `mentor-${kind.toLowerCase()}`;
  // Cố vấn có thể cũng là thành viên đội; mỗi người chỉ nhận một thông báo.
  const memberIds = [...new Set(notice.memberIds)].filter((id) => id !== notice.mentorId);
  return [
    ...(memberIds.length === 0
      ? []
      : [
          buildNotifyEvent({
            ...common,
            dedupeKey: `${key}-team:${notice.bookingId}`,
            recipientIds: memberIds,
            title: `Đội của bạn đã ${verb} lịch cố vấn`,
            body: `Buổi cố vấn lúc ${at}.`,
            linkPath: `/teams/${notice.teamId}/mentoring`,
          }),
        ]),
    buildNotifyEvent({
      ...common,
      dedupeKey: `${key}-mentor:${notice.bookingId}`,
      recipientIds: [notice.mentorId],
      title: `Một đội đã ${verb} lịch cố vấn với bạn`,
      body: `Đội ${notice.teamName}, buổi lúc ${at}.`,
      linkPath: "/mentor/slots",
    }),
  ];
}

/**
 * Nhắc cả đội và Cố vấn trước buổi hẹn (U09). Đội dùng nhóm DEADLINE để sinh viên nhận được qua email
 * hoặc Web Push. Khóa chống trùng gồm giờ hẹn nên đổi giờ thì được nhắc lại theo giờ mới.
 */
export function buildMentorReminderEvents(
  notice: MentorBookingNotice,
): readonly NotifyOutboxEvent[] {
  const at = `${sessionTime.format(notice.startsAt)} (GMT+7)`;
  const common = {
    aggregateType: "TEAM",
    aggregateId: notice.teamId,
    type: "MENTOR_BOOKING_REMINDER",
    title: "Sắp tới buổi cố vấn",
  };
  const key = `${notice.bookingId}:${notice.startsAt.getTime()}`;
  const memberIds = [...new Set(notice.memberIds)].filter((id) => id !== notice.mentorId);
  return [
    ...(memberIds.length === 0
      ? []
      : [
          buildNotifyEvent({
            ...common,
            eventGroup: "DEADLINE",
            dedupeKey: `mentor-remind-team:${key}`,
            recipientIds: memberIds,
            body: `Buổi cố vấn của đội ${notice.teamName} bắt đầu lúc ${at}.`,
            linkPath: `/teams/${notice.teamId}/mentoring`,
          }),
        ]),
    buildNotifyEvent({
      ...common,
      eventGroup: "ROLE_EVENTS",
      dedupeKey: `mentor-remind-mentor:${key}`,
      recipientIds: [notice.mentorId],
      body: `Buổi với đội ${notice.teamName} bắt đầu lúc ${at}.`,
      linkPath: "/mentor/slots",
    }),
  ];
}
