// Quy tắc thuần của Bảng tin ý tưởng ẩn danh (T-103, N05; QT1, QT5, QT11).
import { ApiError } from "../api/errors";
import { checkDropMessageContent, isAnonRestricted, type AnonymousAccount } from "../drop/room";

export const FEED_POST_MAX_LENGTH = 300;
export const FEED_COMMENT_MAX_LENGTH = 500;
export const FEED_POSTS_PER_DAY = 10;
export const FEED_COMMENTS_PER_HOUR = 30;
export const FEED_EXCERPT_MAX_LENGTH = 100;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const VIETNAM_UTC_OFFSET_MS = 7 * MS_PER_HOUR;

export const FEED_REACTION_TYPES = ["CREATIVE", "FEASIBLE", "IMPACTFUL", "NEEDS_WORK"] as const;
export const FEED_COMMENT_TAGS = [
  "TECH_CONTRIBUTION",
  "BUSINESS_CRITIQUE",
  "RISK",
  "JOIN_TEAM",
] as const;

/** Bài và bình luận dùng chung Cổng lọc của phòng Phiên ghép đội: SĐT, email, liên kết, từ cấm. */
export function checkFeedText(text: string): void {
  const violation = checkDropMessageContent(text);
  if (violation !== null) throw new ApiError("CONTENT_FILTERED", { details: { ...violation } });
}

/** Trích đoạn cho khách: không bao giờ chứa toàn văn (cắt tối đa một nửa số ký tự, tối đa 100). */
export function excerpt(text: string): string {
  const chars = Array.from(text);
  const keep = Math.min(FEED_EXCERPT_MAX_LENGTH, Math.floor(chars.length / 2));
  return chars.slice(0, keep).join("") + "…";
}

/** Ngày đăng bài theo giờ Việt Nam (UTC+7): [00:00, 24:00) chứa `now`. */
export function feedDay(now: Date): { start: Date; end: Date } {
  const start =
    Math.floor((now.getTime() + VIETNAM_UTC_OFFSET_MS) / MS_PER_DAY) * MS_PER_DAY -
    VIETNAM_UTC_OFFSET_MS;
  return { start: new Date(start), end: new Date(start + MS_PER_DAY) };
}

/** QT11: tài khoản bị hạn chế ẩn danh không được đăng, bình luận, nhắn (403 ANON_RESTRICTED). */
export function assertFeedWriter(user: AnonymousAccount, now: Date): void {
  if (isAnonRestricted(user, now)) throw new ApiError("ANON_RESTRICTED");
}
