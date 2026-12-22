// Quy tắc phòng thảo luận ẩn danh (N03, QT1, QT5, QT11, QT12, T-070): đồng hồ theo giờ máy chủ,
// kiểm tin nhắn và điều kiện được gửi. Web (API-50) và Realtime (WS-01 → WS-05) dùng chung.
import { z } from "zod";

import { detectPersonalInfo, type PersonalInfoKind } from "./personal-info";
import { containsBannedTerm } from "./statement-filter";
import { codePointLength } from "./text";

/** Trùng CHECK char_length(body) của drop_messages (đếm theo code point). */
export const DROP_MESSAGE_MAX_LENGTH = 1000;
/** QT12, D15: tin nhắn hết hạn lưu sau từng này ngày; Worker dọn theo purge_after. */
export const DROP_MESSAGE_RETENTION_DAYS = 90;
/** QT6: nhãn thay bí danh cho tin SYSTEM_PROMPT và SYSTEM_NOTICE. */
export const DROP_SYSTEM_LABEL = "Hệ thống";
/** WS-03: máy chủ tự phát giờ mỗi chu kỳ này. */
export const DROP_TIME_SYNC_INTERVAL_MS = 10_000;
/**
 * Người trong phòng còn được coi là trực tuyến trong từng này giây sau lần làm mới cuối. Dài hơn hai
 * chu kỳ đồng bộ giờ để một lượt trễ không làm người đang nối bị hiện ngoại tuyến; tiến trình
 * Realtime chết thì cờ tự hết sau thời hạn này.
 */
export const DROP_PRESENCE_TTL_SECONDS = 25;
/** WS-04: clientMsgId được nhớ 24 giờ để gửi lại không nhân bản tin (CONTRACT.md). */
export const DROP_MESSAGE_IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;

export const DROP_ROOM_STATUSES = ["DISCUSSING", "CHOOSING", "ENDED_EARLY", "CLOSED"] as const;
export type DropRoomStatus = (typeof DROP_ROOM_STATUSES)[number];

export const DROP_MESSAGE_KINDS = ["USER", "SYSTEM_PROMPT", "SYSTEM_NOTICE"] as const;
export type DropMessageKind = (typeof DROP_MESSAGE_KINDS)[number];

/** Namespace và tên sự kiện Socket.IO của phòng (mục socketEvents, WS-01 → WS-12). */
export const DROP_NAMESPACE = "/drop";
export const DROP_EVENTS = {
  joinRoom: "join_room",
  roomState: "room_state",
  syncTime: "sync_time",
  serverTime: "server_time",
  sendMessage: "send_message",
  messageCreated: "message_created",
  systemPrompt: "system_prompt",
  pinMessage: "pin_message",
  messagePinned: "message_pinned",
  participantLeft: "participant_left",
  participantRejoined: "participant_rejoined",
  phaseChanged: "phase_changed",
  submitChoice: "submit_choice",
  roomOutcome: "room_outcome",
  roomEndedEarly: "room_ended_early",
} as const;

/** Khóa Redis đánh dấu một người đang nối tới phòng; Realtime ghi, Web và Realtime đọc. */
export function dropPresenceKey(participantId: string): string {
  return `drop:presence:${participantId}`;
}

export function dropMessageIdempotencyKey(
  userId: string,
  roomId: string,
  clientMsgId: string,
): string {
  return `msg_idem:${userId}:${roomId}:${clientMsgId}`;
}

export interface DropRoomTiming {
  readonly status: string;
  readonly discussionEndsAt: Date;
  readonly choiceEndsAt: Date;
  readonly closedAt: Date | null;
}

export interface DropRoomClock {
  readonly status: DropRoomStatus;
  readonly phaseEndsAt: Date;
  /** Làm tròn lên, nên chỉ bằng 0 khi giai đoạn đã hết. */
  readonly remainingSeconds: number;
}

const MS_PER_SECOND = 1000;

function phaseOf(status: DropRoomStatus, phaseEndsAt: Date, now: Date): DropRoomClock {
  const remainingMs = Math.max(0, phaseEndsAt.getTime() - now.getTime());
  return { status, phaseEndsAt, remainingSeconds: Math.ceil(remainingMs / MS_PER_SECOND) };
}

/**
 * Giai đoạn của phòng tại `now` theo giờ máy chủ. Trạng thái đã ghi (kết thúc sớm, đóng, đang chọn)
 * được ưu tiên; phòng còn ghi DISCUSSING hay CHOOSING mà đã qua mốc thì tính theo mốc, nên không
 * phụ thuộc vào việc tác vụ nền đã kịp đổi trạng thái hay chưa. Đúng mốc kết thúc là đã sang giai
 * đoạn sau.
 */
export function dropRoomClock(room: DropRoomTiming, now: Date): DropRoomClock {
  if (room.status === "ENDED_EARLY" || room.status === "CLOSED") {
    return {
      status: room.status,
      phaseEndsAt: room.closedAt ?? room.choiceEndsAt,
      remainingSeconds: 0,
    };
  }
  if (room.status !== "CHOOSING" && now < room.discussionEndsAt) {
    return phaseOf("DISCUSSING", room.discussionEndsAt, now);
  }
  if (now < room.choiceEndsAt) return phaseOf("CHOOSING", room.choiceEndsAt, now);
  return phaseOf("CLOSED", room.choiceEndsAt, now);
}

/** Chỉ có khoảng trắng, ký tự điều khiển hoặc ký tự vô hình (zero-width…). */
const BLANK = /^[\s\p{Cc}\p{Cf}]*$/u;

/**
 * Nội dung tin nhắn: cắt hai đầu, giữ xuống dòng. Từ chối tin trống, quá 1000 ký tự (code point) và
 * ký tự NUL (PostgreSQL không lưu được trong TEXT).
 */
export const dropMessageTextSchema = z
  .string()
  .transform((text) => text.trim())
  .refine((text) => !BLANK.test(text), { message: "Tin nhắn không được để trống." })
  .refine((text) => codePointLength(text) <= DROP_MESSAGE_MAX_LENGTH, {
    message: `Tin nhắn tối đa ${DROP_MESSAGE_MAX_LENGTH} ký tự.`,
  })
  .refine((text) => !text.includes("\u0000"), { message: "Tin nhắn chứa ký tự không hợp lệ." });

// PostgreSQL coi hai cách viết UUID là một. Redis và kênh Socket.IO cần cùng dạng chữ thường.
const dropUuid = z.uuid().transform((id) => id.toLowerCase());

/** Thân của `join_room` và `sync_time`. */
export const dropRoomRefSchema = z.strictObject({ roomId: dropUuid });

/** Thân của `send_message`; trường lạ (vd. participantId, alias) bị từ chối. */
export const dropSendMessageSchema = z.strictObject({
  roomId: dropUuid,
  clientMsgId: dropUuid,
  text: dropMessageTextSchema,
});
export type DropSendMessageInput = z.output<typeof dropSendMessageSchema>;

export interface FlaggedSegment {
  readonly kind: PersonalInfoKind;
  readonly start: number;
  readonly end: number;
  /** Đúng đoạn bị đánh dấu trong tin đã cắt hai đầu, trả lại cho chính người gửi. */
  readonly excerpt: string;
}

export interface DropContentViolation {
  readonly segments: readonly FlaggedSegment[];
  readonly isInappropriate: boolean;
}

/** `null` khi tin sạch; ngược lại là lý do của CONTENT_FILTERED (QT5: không lộ liên hệ trong phòng). */
export function checkDropMessageContent(text: string): DropContentViolation | null {
  const segments = detectPersonalInfo(text).map((match) => ({
    ...match,
    excerpt: text.slice(match.start, match.end),
  }));
  const isInappropriate = containsBannedTerm(text);
  return segments.length === 0 && !isInappropriate ? null : { segments, isInappropriate };
}

export interface AnonymousAccount {
  readonly accountStatus: string;
  readonly anonRestrictedUntil: Date | null;
}

/** QT11: đang bị hạn chế tính năng ẩn danh. Không ghi hạn nghĩa là chưa được gỡ. */
export function isAnonRestricted(account: AnonymousAccount, now: Date): boolean {
  return (
    account.accountStatus === "ANON_RESTRICTED" &&
    (account.anonRestrictedUntil === null || account.anonRestrictedUntil > now)
  );
}

/** Thời điểm Worker được xóa tin (QT12). */
export function dropMessagePurgeAfter(createdAt: Date): Date {
  return new Date(createdAt.getTime() + DROP_MESSAGE_RETENTION_DAYS * 24 * 60 * 60 * MS_PER_SECOND);
}
