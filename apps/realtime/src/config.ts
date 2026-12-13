// Đọc cấu hình riêng của Realtime từ biến môi trường.
import { ConfigError } from "@ud-nexus/core";

/** DATABASE_URL bắt buộc: không tra được phiên thì không cho kết nối nào. */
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
