// Đọc cấu hình kết nối Redis cho hàng đợi BullMQ (T-031).
import { ConfigError } from "@ud-nexus/core";

const REDIS_PROTOCOLS = new Set(["redis:", "rediss:"]);

/**
 * Đọc và kiểm tra REDIS_URL. Worker không chạy được nếu thiếu Redis, nên ném `ConfigError`
 * để tiến trình dừng sớm với hướng dẫn thay vì kết nối thử lại mãi.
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

/** DATABASE_URL bắt buộc: job Phiên ghép đội (T-068) đọc và ghi CSDL. */
export function readDatabaseUrl(env: Readonly<Record<string, string | undefined>>): string {
  const raw = env.DATABASE_URL?.trim();
  if (raw === undefined || raw === "") {
    throw new ConfigError(
      "Thiếu DATABASE_URL.",
      "Tạo .env từ .env.example rồi chạy `docker compose up -d postgres`.",
    );
  }
  return raw;
}
