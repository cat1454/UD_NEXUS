// Đặt tên đội tạo từ đề tài NCKH (R09, API-146). Tên đề tài dài tối đa 255 ký tự và có thể
// trùng tên đội khác, còn đề tài đã đóng thì không sửa tên được, nên hệ thống tự rút gọn và thêm số.
import { TEAM_NAME_MAX_LENGTH } from "./rules";

const ELLIPSIS = "…";

/**
 * Tên đội ở lần thử `ordinal` (từ 1). Lần 1 giữ nguyên tên đề tài; từ lần 2 thêm " (2)", " (3)"...
 * Kết quả luôn trong giới hạn `TEAM_NAME_MAX_LENGTH`, tính cả "…" và hậu tố.
 * Đếm theo ký tự Unicode như VARCHAR của PostgreSQL để không cắt đôi một ký tự.
 */
export function buildDraftTeamName(title: string, ordinal = 1): string {
  if (!Number.isInteger(ordinal) || ordinal < 1) {
    throw new RangeError("Số thứ tự tên đội phải là số nguyên từ 1.");
  }
  const suffix = ordinal === 1 ? "" : ` (${ordinal})`;
  const characters = Array.from(title.trim());
  const available = TEAM_NAME_MAX_LENGTH - suffix.length;
  if (characters.length <= available) return characters.join("") + suffix;

  const kept = characters
    .slice(0, available - ELLIPSIS.length)
    .join("")
    .trimEnd();
  return kept + ELLIPSIS + suffix;
}
