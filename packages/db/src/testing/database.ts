// Tiện ích tạo và dọn schema PostgreSQL tạm cô lập cho test tích hợp (T-017).
// Chỉ import từ mã kiểm thử; từ chối chạy khi NODE_ENV=production.
//
// Kế hoạch hợp nhất với PR #201 (T-013, packages/db/src/testing.ts):
// Vì PR #201 chưa merge vào `develop`, helper này được giữ tạm trong `src/testing/database.ts`
// để T-017 chạy độc lập mà không đụng tệp `src/testing.ts`. Sau khi T-013 và T-017 cùng lên
// `develop`, hợp nhất về một implementation duy nhất (giữ các guard NODE_ENV, reset(), dọn lỗi
// khi migrate fail và escape identifier) và giữ nguyên chữ ký xuất cho cả `createTestDatabase`
// (`@ud-nexus/db/testing`) lẫn `createIsolatedTestDatabase` (`@ud-nexus/db/testing/factories`)
// để mọi caller hiện có tiếp tục tương thích.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { createPrismaClient, type PrismaClient } from "../client";

const run = promisify(execFile);
const packageDir = fileURLToPath(new URL("../..", import.meta.url));
const PREFIX_PATTERN = /^[a-z0-9_]{1,40}$/;

export interface IsolatedTestDatabase {
  readonly prisma: PrismaClient;
  readonly schemaName: string;
  /** Xóa dữ liệu mọi bảng ứng dụng trong schema tạm, giữ nguyên schema và _prisma_migrations. */
  readonly reset: () => Promise<void>;
  /** Xóa hoàn toàn schema tạm và đóng kết nối Prisma (an toàn khi gọi lặp lại). */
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

async function cleanupFailedSchema(baseUrl: string, schemaName: string): Promise<void> {
  let cleanupClient: PrismaClient | undefined;
  try {
    cleanupClient = createPrismaClient(baseUrl);
    await cleanupClient.$executeRawUnsafe(
      `DROP SCHEMA IF EXISTS ${quoteSqlIdentifier(schemaName)} CASCADE`,
    );
  } catch {
    // Ưu tiên ném lại lỗi gốc từ quá trình tạo/migrate schema.
  } finally {
    await cleanupClient?.$disconnect().catch(() => undefined);
  }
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
  const quotedSchema = quoteSqlIdentifier(schemaName);
  const url = new URL(baseUrl);
  url.searchParams.set("schema", schemaName);
  const testUrl = url.toString();

  let prisma: PrismaClient;
  try {
    // shell: true để Windows tìm được prisma.cmd; đối số đều là hằng trong mã nguồn.
    await run("pnpm", ["exec", "prisma", "migrate", "deploy"], {
      cwd: packageDir,
      env: { ...process.env, DATABASE_URL: testUrl },
      shell: process.platform === "win32",
    });
    prisma = createPrismaClient(testUrl);
  } catch (error: unknown) {
    await cleanupFailedSchema(baseUrl, schemaName);
    throw error;
  }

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
      await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${qualified} RESTART IDENTITY`);
    },
    drop: async () => {
      assertNotProduction();
      if (dropped) return;
      dropped = true;
      try {
        await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
      } finally {
        await prisma.$disconnect();
      }
    },
  };
}
