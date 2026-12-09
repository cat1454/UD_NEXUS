// Chuẩn hóa văn bản tiếng Việt cho Cổng lọc nhận định (T-036).

/** Ký tự vô hình hay dùng để độn độ dài hoặc chèn giữa chữ để né bộ lọc. */
const INVISIBLE = /[\u00AD\u200B-\u200F\u2060\uFEFF]/g;

/**
 * Dạng lưu trữ của nhận định: NFC, bỏ ký tự vô hình, gộp khoảng trắng, cắt hai đầu.
 * Dùng NFC để `char_length` của PostgreSQL và bộ đếm phía client đếm giống nhau.
 */
export function normalizeStatement(text: string): string {
  return text.normalize("NFC").replace(INVISIBLE, "").replace(/\s+/gu, " ").trim();
}

/** Số ký tự theo code point, khớp `char_length` của PostgreSQL (không theo UTF-16). */
export function codePointLength(text: string): number {
  let count = 0;
  for (const _ of text) count++;
  return count;
}

/**
 * Dạng so sánh: chữ thường, bỏ dấu tiếng Việt (kể cả đ → d), mọi dấu câu thành khoảng trắng.
 * Hai câu chỉ khác dấu, hoa thường hoặc dấu câu cho cùng kết quả.
 */
export function foldForComparison(text: string): string {
  return normalizeStatement(text)
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Tách từ theo khoảng trắng hoặc dấu câu (đầu vào đã fold hoặc đã chuẩn hóa chữ thường). */
export function words(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== "");
}
