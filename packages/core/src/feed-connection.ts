// Quy tắc thuần của kết nối Bảng tin (T-104, N06; QT1, QT5, QT6, QT11). Kênh 72 giờ của Bảng tin
// tách khỏi kênh 7 ngày sau Phiên ghép đội (SAVED): hai chính sách không dùng chung hằng số.

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export const FEED_CONNECTION_REQUEST_HOURS = 72;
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
  if (
    (row.status === "OPEN" || row.status === "REVEALED") &&
    row.expiresAt &&
    row.expiresAt <= now
  ) {
    // REVEALED giữ nguyên: danh tính đã mở, kênh hết hạn không rút lại.
    return row.status === "OPEN" ? "EXPIRED" : "REVEALED";
  }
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
