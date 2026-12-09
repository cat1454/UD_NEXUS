// Chuẩn hóa văn bản tiếng Việt cho Cổng lọc nhận định (T-036).

/**
 * Ký tự định dạng vô hình (\p{Cf}: gạch nối mềm, zero-width, điều khiển hướng chữ…) trừ ZWJ,
 * cộng các ký tự trông như khoảng trống mà Unicode xếp vào chữ hoặc ký hiệu (Hangul filler, Braille trống).
 */
const INVISIBLE = /(?!\u200D)\p{Cf}|[\u2800\u3164\uFFA0]|\u115F|\u1160|\u17B4|\u17B5/gu;
/** ZWJ chỉ giữ khi nối hai emoji (👨\u200D👩\u200D👧); đứng một mình là ký tự độn. */
const STRAY_ZWJ =
  /(?<!\p{Extended_Pictographic}\uFE0F?)\u200D|\u200D(?!\p{Extended_Pictographic})/gu;
/** Dấu tổ hợp không gắn vào chữ nào (đầu chuỗi hoặc sau khoảng trắng). */
const ORPHAN_MARKS = /(^|\s)\p{M}+/gu;
/** Sau NFC, chữ tiếng Việt không cần quá 2 dấu tổ hợp liền nhau; phần thừa là độn (kiểu "Zalgo"). */
const EXCESS_MARKS = /(\p{M}{2})\p{M}+/gu;

/**
 * Dạng lưu trữ của nhận định: NFC, bỏ ký tự vô hình và dấu tổ hợp độn, gộp khoảng trắng, cắt hai đầu.
 * Dùng NFC để `char_length` của PostgreSQL và bộ đếm phía client đếm giống nhau.
 */
export function normalizeStatement(text: string): string {
  return text
    .normalize("NFC")
    .replace(INVISIBLE, "")
    .replace(STRAY_ZWJ, "")
    .replace(ORPHAN_MARKS, "$1")
    .replace(EXCESS_MARKS, "$1")
    .replace(/\s+/gu, " ")
    .trim();
}

/** Số ký tự theo code point, khớp `char_length` của PostgreSQL (không theo UTF-16). */
export function codePointLength(text: string): number {
  let count = 0;
  for (const _ of text) count++;
  return count;
}

/**
 * Đổi chữ và số toàn khổ (ＦＵＣＫ, ０９０５…) về ASCII mà không đổi độ dài chuỗi,
 * để vị trí đánh dấu trên bản phát hiện vẫn đúng với nhận định gốc.
 */
export function toDetectionView(text: string): string {
  return text.replace(/[\uFF01-\uFF5E\u3000]/g, (ch) =>
    ch === "\u3000" ? " " : String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
  );
}

/**
 * Dạng so sánh: NFKC (gộp chữ toàn khổ, chữ ghép), chữ thường, bỏ dấu tiếng Việt (kể cả đ → d),
 * mọi dấu câu thành khoảng trắng. Hai câu chỉ khác dấu, hoa thường hoặc dấu câu cho cùng kết quả.
 */
export function foldForComparison(text: string): string {
  return normalizeStatement(text)
    .normalize("NFKC")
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
