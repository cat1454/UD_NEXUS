// Tin cuối hiển thị trong danh sách Tin nhắn (N04, N06, T-367): rút gọn một dòng, không thêm danh tính.

/** Số ký tự (code point) tối đa của dòng xem trước tin cuối. */
export const CHANNEL_PREVIEW_MAX_LENGTH = 80;

/** Gộp khoảng trắng và xuống dòng thành một dấu cách, cắt theo code point và thêm "…" khi dài hơn. */
export function channelMessagePreview(text: string): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  const chars = Array.from(flat);
  if (chars.length <= CHANNEL_PREVIEW_MAX_LENGTH) return flat;
  return (
    chars
      .slice(0, CHANNEL_PREVIEW_MAX_LENGTH - 1)
      .join("")
      .trimEnd() + "…"
  );
}
