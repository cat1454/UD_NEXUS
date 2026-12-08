const MIN_PORT = 1;
const MAX_PORT = 65_535;

/** Lỗi cấu hình kèm hướng dẫn khắc phục, để tiến trình dừng sớm với thông báo rõ ràng. */
export class ConfigError extends Error {
  readonly hint: string;

  constructor(message: string, hint: string) {
    super(message);
    this.name = "ConfigError";
    this.hint = hint;
  }
}

/**
 * Đọc số cổng từ biến môi trường. Trả về `fallback` khi biến không đặt hoặc rỗng.
 * Ném `ConfigError` khi giá trị không phải số nguyên trong khoảng 1–65535.
 */
export function readPort(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  fallback: number,
): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") return fallback;

  const port = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    throw new ConfigError(
      `${name}="${raw}" không phải số cổng hợp lệ.`,
      `Đặt ${name} là số nguyên từ ${MIN_PORT} đến ${MAX_PORT} hoặc bỏ trống để dùng ${fallback}.`,
    );
  }
  return port;
}

/**
 * Đọc một origin (`http(s)://host[:port]`) từ biến môi trường, dùng cho CORS có gửi cookie.
 * - Ở production (`NODE_ENV=production`) biến là bắt buộc, không rơi về giá trị dev.
 * - Từ chối `*`, đường dẫn, query, fragment và giao thức khác http/https.
 */
export function readOrigin(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  devFallback: string,
): string {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") {
    if (env.NODE_ENV === "production") {
      throw new ConfigError(
        `Thiếu ${name} khi chạy production.`,
        `Đặt ${name} là địa chỉ gốc của web, ví dụ https://nexus.udn.vn.`,
      );
    }
    return devFallback;
  }

  const hint = `Đặt ${name} dạng http(s)://tên-miền[:cổng], không có đường dẫn, ví dụ https://nexus.udn.vn.`;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`${name}="${raw}" không phải URL hợp lệ.`, hint);
  }
  const isHttp = url.protocol === "http:" || url.protocol === "https:";
  const isBareOrigin =
    url.pathname === "/" && url.search === "" && url.hash === "" && !raw.endsWith("/");
  if (!isHttp || !isBareOrigin || url.username !== "" || url.password !== "") {
    throw new ConfigError(`${name}="${raw}" không phải origin hợp lệ.`, hint);
  }
  return url.origin;
}
