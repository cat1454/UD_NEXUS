// Implementation duy nhất quản lý vòng đời schema PostgreSQL tạm cho test tích hợp (T-017).
// Dùng chung cho cả `@ud-nexus/db/testing` (`createTestDatabase`) và
// `@ud-nexus/db/testing/factories` (`createIsolatedTestDatabase`).
// Chỉ import từ mã kiểm thử; từ chối chạy khi NODE_ENV=production.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { createPrismaClient, type PrismaClient } from "../client";

const run = promisify(execFile);
const packageDir = fileURLToPath(new URL("../..", import.meta.url));
const PREFIX_PATTERN = /^[a-z0-9_]{1,40}$/;
const POSTGRES_URI_PATTERN = /\bpostgres(?:ql)?:\/\/[^\s'"`]+/gi;

export interface IsolatedTestDatabase {
  readonly prisma: PrismaClient;
  readonly schemaName: string;
  /** Xóa dữ liệu mọi bảng ứng dụng trong schema tạm, giữ nguyên schema và _prisma_migrations. */
  readonly reset: () => Promise<void>;
  /** Xóa hoàn toàn schema tạm và đóng kết nối Prisma (an toàn khi gọi lặp lại sau khi đã xóa thành công). */
  readonly drop: () => Promise<void>;
}

/** Escape SQL identifier theo chuẩn PostgreSQL (nhân đôi dấu ngoặc kép bên trong). */
export function quoteSqlIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

/** Chặn sử dụng helper tạo/reset/drop schema kiểm thử trên môi trường production. */
export function assertNotProduction(
  env: Readonly<Record<string, string | undefined>> = process.env,
): void {
  if (env.NODE_ENV === "production") {
    throw new Error(
      "Từ chối chạy tiện ích CSDL kiểm thử khi NODE_ENV=production. Chỉ dùng trên môi trường phát triển hoặc CI.",
    );
  }
}

export function validateTestSchemaPrefix(prefix: string): void {
  if (!PREFIX_PATTERN.test(prefix) || prefix === "public" || prefix.startsWith("pg_")) {
    throw new Error(
      `Prefix schema tạm không hợp lệ: "${prefix}". Chỉ dùng chữ thường, số, "_" (1–40 ký tự) và không dùng "public" hoặc "pg_*".`,
    );
  }
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/** Ẩn mọi chuỗi kết nối PostgreSQL chứa thông tin xác thực trước khi đưa vào thông điệp lỗi. */
export function sanitizeDatabaseError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(POSTGRES_URI_PATTERN, "postgresql://***");
}

/**
 * Chạy bước khởi tạo schema/migration; nếu thất bại thì chạy dọn schema tạm mà không nuốt lỗi dọn dẹp.
 * Giữ lại cả lỗi gốc và lỗi dọn dẹp (qua AggregateError), đồng thời che mọi URL kết nối/bí mật.
 */
export async function runWithSchemaCleanup<T>(
  schemaName: string,
  setup: () => Promise<T>,
  cleanup: () => Promise<void>,
): Promise<T> {
  try {
    return await setup();
  } catch (error: unknown) {
    const safeOriginal = new Error(
      `Khởi tạo schema tạm "${schemaName}" thất bại: ${sanitizeDatabaseError(error)}`,
    );
    try {
      await cleanup();
    } catch (cleanupError: unknown) {
      const safeCleanup = new Error(
        `Không thể tự dọn schema tạm "${schemaName}" (cần kiểm tra xóa tay): ${sanitizeDatabaseError(cleanupError)}`,
      );
      throw new AggregateError(
        [safeOriginal, safeCleanup],
        `Khởi tạo và tự dọn schema tạm "${schemaName}" đều thất bại (cần kiểm tra xóa tay).`,
      );
    }
    throw safeOriginal;
  }
}

export interface TestDatabasePrismaHandle {
  readonly $queryRawUnsafe: <T = unknown>(query: string, ...values: unknown[]) => PromiseLike<T>;
  readonly $executeRawUnsafe: (query: string, ...values: unknown[]) => PromiseLike<number>;
  readonly $disconnect: () => Promise<void>;
}

/** Tạo handle reset/drop cho schema tạm; chỉ đánh dấu `dropped = true` sau khi DROP SCHEMA thành công. */
export function createTestDatabaseHandle<TPrisma extends TestDatabasePrismaHandle>(
  prisma: TPrisma,
  schemaName: string,
): {
  readonly prisma: TPrisma;
  readonly schemaName: string;
  readonly reset: () => Promise<void>;
  readonly drop: () => Promise<void>;
} {
  const quotedSchema = quoteSqlIdentifier(schemaName);
  let dropped = false;

  return {
    prisma,
    schemaName,
    reset: async () => {
      assertNotProduction();
      if (dropped) {
        throw new Error(`Không thể reset schema tạm "${schemaName}" sau khi đã drop.`);
      }
      const tables = await prisma.$queryRawUnsafe<{ table_name: string }[]>(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema = $1 AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'
         ORDER BY table_name`,
        schemaName,
      );
      if (tables.length === 0) return;
      // Liệt kê đủ mọi bảng ứng dụng trong schema tạm nên không cần CASCADE, tránh lan sang schema khác.
      const qualified = tables
        .map((row) => `${quotedSchema}.${quoteSqlIdentifier(row.table_name)}`)
        .join(", ");
      // Only the owner of this isolated test schema can bypass the TRUNCATE guard.
      // A single DO statement restores the triggers atomically, including on failure.
      if (tables.some((row) => row.table_name === "audit_logs")) {
        await prisma.$executeRawUnsafe(`DO $$ BEGIN
          ALTER TABLE ${quotedSchema}.audit_logs DISABLE TRIGGER audit_logs_no_truncate;
          ALTER TABLE IF EXISTS ${quotedSchema}.judge_faculty_reviews DISABLE TRIGGER judge_faculty_reviews_no_truncate;
          TRUNCATE TABLE ${qualified} RESTART IDENTITY;
          ALTER TABLE IF EXISTS ${quotedSchema}.judge_faculty_reviews ENABLE TRIGGER judge_faculty_reviews_no_truncate;
          ALTER TABLE ${quotedSchema}.audit_logs ENABLE TRIGGER audit_logs_no_truncate;
        END $$`);
      } else {
        await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${qualified} RESTART IDENTITY`);
      }
    },
    drop: async () => {
      assertNotProduction();
      if (dropped) return;
      let dropError: Error | undefined;
      try {
        await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
        dropped = true;
      } catch (error: unknown) {
        dropError = toError(error);
      }
      try {
        await prisma.$disconnect();
      } catch (disconnectError: unknown) {
        if (dropError !== undefined) {
          throw new AggregateError(
            [
              new Error(
                `Không thể xóa schema tạm "${schemaName}": ${sanitizeDatabaseError(dropError)}`,
              ),
              new Error(`Không thể đóng kết nối Prisma: ${sanitizeDatabaseError(disconnectError)}`),
            ],
            `Xóa schema tạm "${schemaName}" và đóng kết nối Prisma đều thất bại.`,
          );
        }
        throw toError(disconnectError);
      }
      if (dropError !== undefined) throw dropError;
    },
  };
}

async function cleanupFailedSchema(baseUrl: string, schemaName: string): Promise<void> {
  let cleanupClient: PrismaClient | undefined;
  let cleanupError: Error | undefined;
  try {
    cleanupClient = createPrismaClient(baseUrl);
    await cleanupClient.$executeRawUnsafe(
      `DROP SCHEMA IF EXISTS ${quoteSqlIdentifier(schemaName)} CASCADE`,
    );
  } catch (error: unknown) {
    cleanupError = toError(error);
  } finally {
    try {
      await cleanupClient?.$disconnect();
    } catch (disconnectError: unknown) {
      cleanupError ??= toError(disconnectError);
    }
  }
  if (cleanupError !== undefined) throw cleanupError;
}

/**
 * Tạo schema tạm `<prefix>_<hex>` trên DATABASE_URL và áp toàn bộ migration hiện có.
 * Nếu tạo schema hoặc chạy `prisma migrate deploy` thất bại giữa chừng, tự dọn schema tạm trước khi ném lỗi.
 */
export async function createIsolatedTestDatabase(prefix = "it"): Promise<IsolatedTestDatabase> {
  assertNotProduction();
  validateTestSchemaPrefix(prefix);

  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl) {
    throw new Error(
      "Thiếu DATABASE_URL cho test tích hợp. Chạy `docker compose up -d postgres` và tạo .env từ .env.example.",
    );
  }

  const schemaName = `${prefix}_${randomBytes(4).toString("hex")}`;
  const url = new URL(baseUrl);
  url.searchParams.set("schema", schemaName);
  const testUrl = url.toString();

  const prisma = await runWithSchemaCleanup(
    schemaName,
    async () => {
      // shell: true để Windows tìm được prisma.cmd; đối số đều là hằng trong mã nguồn.
      await run("pnpm", ["exec", "prisma", "migrate", "deploy"], {
        cwd: packageDir,
        env: { ...process.env, DATABASE_URL: testUrl },
        shell: process.platform === "win32",
      });
      return createPrismaClient(testUrl);
    },
    () => cleanupFailedSchema(baseUrl, schemaName),
  );

  return createTestDatabaseHandle(prisma, schemaName);
}
