// Cấu hình riêng của Worker. REDIS_URL đọc bằng readRedisUrl dùng chung trong @ud-nexus/core.
import { ConfigError } from "@ud-nexus/core";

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
