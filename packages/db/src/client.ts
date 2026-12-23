import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "./generated/prisma/client";
import { createStatementNamer } from "./statement-names";

export { PrismaClient };

/** Tên schema dạng định danh PostgreSQL không cần escape (tối đa 63 byte). */
const SCHEMA_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/** Cấu hình kết nối `pg` và schema Prisma lấy từ DATABASE_URL. */
export interface PgConnectionConfig {
  readonly connectionString: string;
  /**
   * Tham số khởi động phiên PostgreSQL khi URL chỉ định `?schema=`: giữ `options` của URL (hoặc
   * PGOPTIONS nếu URL không có) rồi thêm `search_path` ở cuối.
   */
  readonly options?: string;
  readonly schema?: string;
}

type Env = Readonly<Record<string, string | undefined>>;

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
 *
 * `pg` lấy `options` trong URL đè lên `options` truyền riêng, và bỏ qua PGOPTIONS khi đã có `options`.
 * Vì vậy khi có `?schema=`, hàm gỡ `options` khỏi URL rồi gộp nó (hoặc PGOPTIONS) với `search_path`
 * thành một chuỗi, để các tham số như `statement_timeout` vẫn được áp dụng cùng schema.
 */
export function resolvePgConnection(
  databaseUrl: string,
  env: Env = process.env,
): PgConnectionConfig {
  const url = parseDatabaseUrl(databaseUrl);
  const schema = url.searchParams.get("schema") ?? undefined;
  if (schema === undefined) return { connectionString: url.toString() };

  if (!SCHEMA_NAME_PATTERN.test(schema)) {
    throw new Error(
      `Tham số schema trong DATABASE_URL không hợp lệ: "${schema}". Chỉ dùng chữ, số và "_", bắt đầu bằng chữ hoặc "_" (tối đa 63 ký tự).`,
    );
  }
  const startupOptions = url.searchParams.get("options") ?? env.PGOPTIONS ?? "";
  url.searchParams.delete("schema");
  url.searchParams.delete("options");
  // search_path đặt sau cùng: PostgreSQL lấy giá trị `-c` cuối nếu một tham số bị đặt hai lần.
  const options = [startupOptions.trim(), `-c search_path="${schema}"`]
    .filter((part) => part !== "")
    .join(" ");
  return { connectionString: url.toString(), options, schema };
}

export interface PrismaClientOptions {
  /** Số kết nối tối đa của pool `pg`; bỏ trống dùng mặc định của `pg` (10). */
  readonly maxConnections?: number;
  /**
   * Giữ câu lệnh đã chuẩn bị trên từng kết nối, cho tiến trình lặp lại ít câu lệnh rất nhiều lần
   * (Realtime). Không bật khi đi qua PgBouncer chế độ transaction.
   */
  readonly usePreparedStatements?: boolean;
}

/** Tạo Prisma Client kết nối PostgreSQL qua driver adapter `pg` (Prisma 7 bắt buộc dùng adapter). */
export function createPrismaClient(
  databaseUrl: string,
  env: Env = process.env,
  { maxConnections, usePreparedStatements = false }: PrismaClientOptions = {},
): PrismaClient {
  const { connectionString, options, schema } = resolvePgConnection(databaseUrl, env);
  const adapter = new PrismaPg(
    {
      connectionString,
      ...(options === undefined ? {} : { options }),
      ...(maxConnections === undefined ? {} : { max: maxConnections }),
    },
    {
      ...(schema === undefined ? {} : { schema }),
      ...(usePreparedStatements ? { statementNameGenerator: createStatementNamer() } : {}),
    },
  );
  return new PrismaClient({ adapter });
}
