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

/** Mặc định một tiến trình: đủ cho máy phát triển và máy chủ ít nhân. */
export const DEFAULT_PROCESSES = 1;
const MAX_PROCESSES = 16;

/**
 * Số tiến trình Realtime cùng nghe một cổng (REALTIME_PROCESSES). Một tiến trình Node chỉ dùng một nhân,
 * nên nhận kết nối nhanh hơn phải thêm tiến trình; đặt không quá số nhân của máy. Mỗi tiến trình có pool
 * CSDL riêng ({@link readDbPoolMax}).
 */
export function readProcessCount(env: Readonly<Record<string, string | undefined>>): number {
  return readBoundedInteger(env, "REALTIME_PROCESSES", MAX_PROCESSES, DEFAULT_PROCESSES);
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
  return readBoundedInteger(env, "REALTIME_DB_POOL_MAX", MAX_DB_POOL, DEFAULT_DB_POOL_MAX);
}

/** Số nguyên từ 1 tới `max`; bỏ trống thì dùng `fallback`. */
function readBoundedInteger(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  max: number,
  fallback: number,
): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") return fallback;
  const value = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new ConfigError(
      `${name}="${raw}" không hợp lệ.`,
      `Đặt số nguyên từ 1 đến ${max} hoặc bỏ trống để dùng ${fallback}.`,
    );
  }
  return value;
}
