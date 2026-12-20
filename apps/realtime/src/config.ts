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

/** Mặc định 20: pool 10 của `pg` dồn hàng đợi ở 1.000 kết nối khi CSDL chậm đi chút ít (T-124). */
export const DEFAULT_DB_POOL_MAX = 20;
const MAX_DB_POOL = 100;

/**
 * Số kết nối CSDL tối đa của Realtime (REALTIME_DB_POOL_MAX). Mỗi sự kiện của socket tra CSDL, nên pool
 * nhỏ thành hàng đợi trước khi CPU hay CSDL bão hòa. Tổng pool của Web, Worker và mọi tiến trình
 * Realtime phải nhỏ hơn `max_connections` của PostgreSQL (mặc định 100).
 */
export function readDbPoolMax(env: Readonly<Record<string, string | undefined>>): number {
  const raw = env.REALTIME_DB_POOL_MAX?.trim();
  if (raw === undefined || raw === "") return DEFAULT_DB_POOL_MAX;
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(value) || value < 1 || value > MAX_DB_POOL) {
    throw new ConfigError(
      `REALTIME_DB_POOL_MAX="${raw}" không hợp lệ.`,
      `Đặt số nguyên từ 1 đến ${MAX_DB_POOL} hoặc bỏ trống để dùng ${DEFAULT_DB_POOL_MAX}.`,
    );
  }
  return value;
}
