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

/** Hướng dẫn khi tiến trình không mở được cổng (lỗi bất đồng bộ của `server.listen`). */
export function describeListenError(
  error: Readonly<{ code?: string }>,
  portVariable: string,
  port: number,
): ConfigError | undefined {
  if (error.code === "EADDRINUSE") {
    return new ConfigError(
      `Cổng ${port} đang được tiến trình khác dùng.`,
      `Tắt tiến trình đang chiếm cổng hoặc đặt ${portVariable} sang cổng khác.`,
    );
  }
  if (error.code === "EACCES") {
    return new ConfigError(
      `Không có quyền mở cổng ${port}.`,
      `Đặt ${portVariable} là cổng lớn hơn 1024 hoặc chạy với quyền phù hợp.`,
    );
  }
  return undefined;
}

/**
 * Đọc một origin (`http(s)://host[:port]`) từ biến môi trường, dùng cho CORS có gửi cookie.
 * - Ở production (`NODE_ENV=production`) biến là bắt buộc, không rơi về giá trị dev.
 * - Từ chối `*`, đường dẫn, query, fragment, thông tin đăng nhập và giao thức khác http/https.
 * - Thông báo lỗi không chứa giá trị của biến (tránh lộ mật khẩu vào log).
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

  // Kiểm tra trên chuỗi gốc, trước khi new URL() chuẩn hóa (vd. "/a/.." hay "?" sẽ bị nuốt mất).
  const match = /^https?:\/\/([^/?#\s]*)$/i.exec(raw);
  if (!match) {
    if (!/^https?:\/\//i.test(raw)) invalidOrigin(name, "phải bắt đầu bằng http:// hoặc https://");
    invalidOrigin(name, "không được có đường dẫn, query, fragment hay khoảng trắng");
  }
  const authority = match[1] ?? "";
  if (authority.includes("@")) invalidOrigin(name, "không được chứa tên đăng nhập hay mật khẩu");
  if (authority === "") invalidOrigin(name, "thiếu tên miền");

  try {
    return new URL(raw).origin;
  } catch {
    return invalidOrigin(name, "tên miền hoặc cổng không hợp lệ");
  }
}

/** Không đưa giá trị vào thông báo: URL có thể chứa user:password và sẽ bị ghi ra log. */
function invalidOrigin(name: string, reason: string): never {
  throw new ConfigError(
    `${name} không phải origin hợp lệ: ${reason}.`,
    `Đặt ${name} dạng http(s)://tên-miền[:cổng], không có đường dẫn, ví dụ https://nexus.udn.vn.`,
  );
}

const REDIS_PROTOCOLS = new Set(["redis:", "rediss:"]);

/**
 * Đọc và kiểm tra REDIS_URL (Worker: hàng đợi BullMQ; Realtime: Redis adapter). Không có Redis thì
 * tiến trình không chạy được, nên ném `ConfigError` để dừng sớm với hướng dẫn thay vì kết nối thử lại mãi.
 */
export function readRedisUrl(env: Readonly<Record<string, string | undefined>>): string {
  const raw = env.REDIS_URL?.trim();
  if (raw === undefined || raw === "") {
    throw new ConfigError(
      "Thiếu REDIS_URL.",
      'Đặt REDIS_URL trong .env, ví dụ "redis://localhost:6379" (chạy cục bộ) hoặc "redis://redis:6379" (Docker Compose).',
    );
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(
      "REDIS_URL không phải URL hợp lệ.",
      'Dùng dạng "redis://[user:password@]host:port[/db]" hoặc "rediss://" khi bật TLS.',
    );
  }
  if (!REDIS_PROTOCOLS.has(url.protocol) || url.hostname === "") {
    throw new ConfigError(
      `REDIS_URL phải bắt đầu bằng redis:// hoặc rediss:// và có tên máy (đang là "${url.protocol}//").`,
      'Dùng dạng "redis://[user:password@]host:port[/db]" hoặc "rediss://" khi bật TLS.',
    );
  }
  return raw;
}
