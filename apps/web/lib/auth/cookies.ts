// Đọc và ghi cookie cho Route Handler dùng `Request`/`Response` chuẩn (không phụ thuộc NextRequest).

export interface CookieOptions {
  readonly path: string;
  readonly secure: boolean;
  /** Mặc định HttpOnly: JavaScript phía trình duyệt không đọc được. */
  readonly httpOnly?: boolean;
  readonly sameSite?: "Lax" | "Strict";
  readonly maxAgeSeconds?: number;
  readonly expires?: Date;
}

const COOKIE_NAME = /^[A-Za-z0-9_-]+$/;
const COOKIE_VALUE = /^[A-Za-z0-9._~-]*$/;

/** Dựng giá trị header Set-Cookie. Chỉ nhận tên và giá trị an toàn (không cần mã hóa thêm). */
export function serializeCookie(name: string, value: string, options: CookieOptions): string {
  if (!COOKIE_NAME.test(name) || !COOKIE_VALUE.test(value)) {
    throw new Error(`Cookie ${name} có tên hoặc giá trị không hợp lệ`);
  }
  const parts = [`${name}=${value}`, `Path=${options.path}`];
  if (options.maxAgeSeconds !== undefined) parts.push(`Max-Age=${options.maxAgeSeconds}`);
  if (options.expires !== undefined) parts.push(`Expires=${options.expires.toUTCString()}`);
  if (options.httpOnly ?? true) parts.push("HttpOnly");
  if (options.secure) parts.push("Secure");
  parts.push(`SameSite=${options.sameSite ?? "Lax"}`);
  return parts.join("; ");
}

/** Set-Cookie xóa cookie: cùng Path, hết hạn ngay. */
export function clearCookie(name: string, options: Pick<CookieOptions, "path" | "secure">): string {
  return serializeCookie(name, "", { ...options, maxAgeSeconds: 0 });
}

/** Lấy giá trị cookie `name` từ header Cookie; `undefined` khi không có. */
export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (header === null) return undefined;
  for (const pair of header.split(";")) {
    const separator = pair.indexOf("=");
    if (separator < 0) continue;
    if (pair.slice(0, separator).trim() === name) return pair.slice(separator + 1).trim();
  }
  return undefined;
}
