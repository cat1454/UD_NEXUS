// Tham số returnTo chỉ nhận đường dẫn tương đối nội bộ để chống Open Redirect (Tab 2 mục 2.1).

export const DEFAULT_RETURN_TO = "/";

const MAX_RETURN_TO_LENGTH = 2048;
const PLACEHOLDER_ORIGIN = "http://return-to.invalid";
/** Quay lại chính luồng đăng nhập sẽ tạo vòng lặp chuyển hướng. */
const BLOCKED_PREFIX = "/api/v1/auth/oidc/";

/**
 * Trả lại `raw` nếu là đường dẫn nội bộ an toàn, ngược lại trả `DEFAULT_RETURN_TO`.
 * Từ chối: URL tuyệt đối, `//host`, dấu `\` (trình duyệt hiểu như `/`), ký tự điều khiển kể cả dạng
 * mã hóa %00–%1F, và chuỗi quá dài. Kiểm lại bằng `URL` để chắc origin không đổi, rồi kiểm lại
 * `//` trên đường dẫn đã chuẩn hóa: `/.//evil` hay `/a/..//evil` chuẩn hóa thành `//evil`.
 */
export function sanitizeReturnTo(raw: string | undefined): string {
  if (raw === undefined || raw === "" || raw.length > MAX_RETURN_TO_LENGTH) {
    return DEFAULT_RETURN_TO;
  }
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return DEFAULT_RETURN_TO;
  if (hasControlCharacter(raw) || /%(?:[01][0-9a-f]|7f)/i.test(raw)) return DEFAULT_RETURN_TO;

  const url = new URL(raw, PLACEHOLDER_ORIGIN);
  if (url.origin !== PLACEHOLDER_ORIGIN) return DEFAULT_RETURN_TO;

  const path = `${url.pathname}${url.search}${url.hash}`;
  if (path.startsWith("//") || path.startsWith(BLOCKED_PREFIX)) return DEFAULT_RETURN_TO;
  return path;
}

function hasControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}
