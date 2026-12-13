import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "./generated/prisma/client";

export { PrismaClient };

/** Tên schema dạng định danh PostgreSQL không cần escape (tối đa 63 byte). */
const SCHEMA_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/** Cấu hình kết nối `pg` và schema Prisma lấy từ DATABASE_URL. */
export interface PgConnectionConfig {
  readonly connectionString: string;
  /** Tham số khởi động phiên PostgreSQL; có `search_path` khi URL chỉ định `?schema=`. */
  readonly options?: string;
  readonly schema?: string;
}

function parseDatabaseUrl(databaseUrl: string): URL {
  try {
    return new URL(databaseUrl);
  } catch {
    // Không đưa chuỗi gốc vào lỗi: URL có chứa mật khẩu CSDL.
    throw new Error(
      "DATABASE_URL không phải URL hợp lệ. Dùng dạng postgresql://user:mat-khau@host:5432/ten-csdl?schema=public.",
    );
  }
}

/**
 * Tách `?schema=` khỏi DATABASE_URL (thư viện `pg` không đọc tham số này).
 *
 * Adapter chỉ gắn schema vào câu lệnh do Prisma sinh; `$queryRaw`/`$executeRaw` vẫn chạy theo
 * `search_path` của phiên, mặc định là `public`. Đặt `search_path` bằng đúng schema đó để raw SQL
 * (khóa dòng `FOR UPDATE`, truy vấn tay) đọc cùng bảng với Prisma, kể cả schema tạm của test tích hợp.
 */
export function resolvePgConnection(databaseUrl: string): PgConnectionConfig {
  const url = parseDatabaseUrl(databaseUrl);
  const schema = url.searchParams.get("schema") ?? undefined;
  url.searchParams.delete("schema");
  const connectionString = url.toString();
  if (schema === undefined) return { connectionString };

  if (!SCHEMA_NAME_PATTERN.test(schema)) {
    throw new Error(
      `Tham số schema trong DATABASE_URL không hợp lệ: "${schema}". Chỉ dùng chữ, số và "_", bắt đầu bằng chữ hoặc "_" (tối đa 63 ký tự).`,
    );
  }
  return { connectionString, options: `-c search_path="${schema}"`, schema };
}

/** Tạo Prisma Client kết nối PostgreSQL qua driver adapter `pg` (Prisma 7 bắt buộc dùng adapter). */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  const { connectionString, options, schema } = resolvePgConnection(databaseUrl);
  const adapter = new PrismaPg(
    options === undefined ? { connectionString } : { connectionString, options },
    schema === undefined ? {} : { schema },
  );
  return new PrismaClient({ adapter });
}
