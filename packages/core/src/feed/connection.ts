import type { ChannelStatusChangedPayload } from "../connections/channel";

// Quy tắc thuần của kết nối Bảng tin (T-104, N06; QT1, QT5, QT6, QT11). Kênh 72 giờ của Bảng tin
// tách khỏi kênh 7 ngày sau Phiên ghép đội (SAVED): hai chính sách không dùng chung hằng số.

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export const FEED_CONNECTION_REQUEST_HOURS = 72;
export const FEED_CONNECTION_RETRY_HOURS = 24;
export const FEED_CONNECTION_CHANNEL_HOURS = 72;
export const FEED_CONNECTION_REVEAL_WINDOW_HOURS = 24;
export const FEED_CONNECTION_MAX_OPEN_PER_POST = 5;
export const FEED_CONNECTION_REQUESTS_PER_HOUR = 20;
export const FEED_CONNECTION_MESSAGE_MAX_LENGTH = 1000;
export const FEED_CONNECTION_MESSAGE_RETENTION_DAYS = 90;

export const FEED_CONNECTION_BOXES = [
  "INCOMING",
  "OUTGOING",
  "OPEN",
  "EXPIRED",
  "REVEALED",
] as const;
export type FeedConnectionBox = (typeof FEED_CONNECTION_BOXES)[number];

export type FeedConnectionStatus =
  "REQUESTED" | "REQUEST_EXPIRED" | "OPEN" | "EXPIRED" | "CLOSED" | "REVEALED";

export interface FeedConnectionTimes {
  readonly status: string;
  readonly requestExpiresAt: Date;
  readonly expiresAt: Date | null;
  readonly revealDeadline: Date | null;
}

/** Trạng thái hiệu lực tại `now`: hết hạn được suy ra từ mốc giờ, không phụ thuộc job quét. */
export function effectiveConnectionStatus(
  row: FeedConnectionTimes,
  now: Date,
): FeedConnectionStatus {
  if (row.status === "REQUESTED" && row.requestExpiresAt <= now) return "REQUEST_EXPIRED";
  // Kênh đã lộ diện giữ nguyên REVEALED sau cả hai mốc.
  if (
    (row.status === "OPEN" || row.status === "EXPIRED") &&
    row.revealDeadline &&
    row.revealDeadline <= now
  )
    return "CLOSED";
  if (row.status === "OPEN" && row.expiresAt && row.expiresAt <= now) return "EXPIRED";
  return row.status as FeedConnectionStatus;
}

/** Kênh còn nhận tin: OPEN hoặc REVEALED và chưa quá `expiresAt`. */
export function canSendChannelMessage(row: FeedConnectionTimes, now: Date): boolean {
  const status = row.status;
  if (status !== "OPEN" && status !== "REVEALED") return false;
  return row.expiresAt !== null && row.expiresAt > now;
}

export function channelWindow(now: Date): { expiresAt: Date; revealDeadline: Date } {
  const expiresAt = new Date(now.getTime() + FEED_CONNECTION_CHANNEL_HOURS * MS_PER_HOUR);
  const revealDeadline = new Date(
    expiresAt.getTime() + FEED_CONNECTION_REVEAL_WINDOW_HOURS * MS_PER_HOUR,
  );
  return { expiresAt, revealDeadline };
}

export function connectionRequestExpiresAt(now: Date): Date {
  return new Date(now.getTime() + FEED_CONNECTION_REQUEST_HOURS * MS_PER_HOUR);
}

export function feedMessagePurgeAfter(createdAt: Date): Date {
  return new Date(createdAt.getTime() + FEED_CONNECTION_MESSAGE_RETENTION_DAYS * MS_PER_DAY);
}

/** Cả hai chiều của một cặp (chủ bài, người bình luận) cùng quy về một bên còn lại. */
export function connectionPeer(
  row: { readonly posterId: string; readonly commenterId: string },
  userId: string,
): "POSTER" | "COMMENTER" | null {
  if (row.posterId === userId) return "POSTER";
  if (row.commenterId === userId) return "COMMENTER";
  return null;
}

export interface FeedChannelStatusSource extends FeedConnectionTimes {
  readonly id: string;
}

/** Payload WS-16 của kênh FEED tại `now` (trạng thái hiệu lực, không phụ thuộc job quét). */
export function feedChannelStatusPayload(
  row: FeedChannelStatusSource,
  now: Date,
): ChannelStatusChangedPayload {
  const status = effectiveConnectionStatus(row, now);
  return {
    channelType: "FEED",
    channelId: row.id,
    status,
    expiresAt: row.expiresAt ? row.expiresAt.toISOString() : null,
    choiceDeadlineAt: row.revealDeadline ? row.revealDeadline.toISOString() : null,
    revealed: status === "REVEALED",
  };
}

/** Còn trong cửa sổ 24 giờ chọn Xem danh tính sau khi kênh hết hạn. */
function isInRevealWindow(row: FeedConnectionTimes, now: Date): boolean {
  return row.revealDeadline !== null && row.revealDeadline > now;
}

/**
 * Quyền vào phòng của kênh FEED (WS-13): chỉ kênh đã mở. Kênh EXPIRED còn cửa sổ chọn 24 giờ vào ở chế độ
 * chỉ đọc để nhận REVEALED/CLOSED; REVEALED hết 72 giờ và kênh của bài đang bị ẩn cũng chỉ đọc. Yêu cầu chưa chấp nhận, kênh đã
 * đóng và cặp đã chặn bí danh không được vào.
 */
export function feedChannelJoinDecision(
  row: FeedChannelStatusSource,
  options: { readonly isBlocked: boolean; readonly isPostVisible?: boolean },
  now: Date,
): { isReadOnly: boolean; status: ChannelStatusChangedPayload } | null {
  if (options.isBlocked) return null;
  const status = effectiveConnectionStatus(row, now);
  const canJoin =
    status === "OPEN" ||
    status === "REVEALED" ||
    (status === "EXPIRED" && isInRevealWindow(row, now));
  if (!canJoin) return null;
  return {
    // Bài bị ẩn do báo cáo: kênh tạm ngừng (chỉ đọc) cho tới khi kiểm duyệt kết luận.
    isReadOnly: options.isPostVisible === false || !canSendChannelMessage(row, now),
    status: feedChannelStatusPayload(row, now),
  };
}

/** WS-16: nhắc chọn Xem danh tính khi kênh OPEN còn không quá ngần này giờ. */
export const FEED_CONNECTION_REMINDER_HOURS = 12;

export function isFeedReminderDue(row: FeedConnectionTimes, now: Date): boolean {
  if (row.status !== "OPEN" || row.expiresAt === null || row.expiresAt <= now) return false;
  return row.expiresAt.getTime() - now.getTime() <= FEED_CONNECTION_REMINDER_HOURS * MS_PER_HOUR;
}
