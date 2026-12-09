// Tiện ích cho test tích hợp của các gói khác (Web, Worker): tạo schema PostgreSQL tạm, áp migration,
// trả Prisma Client trỏ vào schema đó và hàm xóa schema. Chỉ import từ test.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { createPrismaClient, type PrismaClient } from "./client";

const run = promisify(execFile);
const packageDir = fileURLToPath(new URL("..", import.meta.url));

export interface TestDatabase {
  readonly prisma: PrismaClient;
  readonly schemaName: string;
  /** Xóa schema tạm và đóng kết nối. */
  readonly drop: () => Promise<void>;
}

/**
 * Tạo schema tạm `<prefix>_<ngẫu nhiên>` trên DATABASE_URL và áp toàn bộ migration.
 * `prefix` chỉ gồm chữ thường, số và `_`.
 */
export async function createTestDatabase(prefix: string): Promise<TestDatabase> {
  if (!/^[a-z0-9_]{1,40}$/.test(prefix)) throw new Error(`prefix không hợp lệ: ${prefix}`);
  const baseUrl = process.env.DATABASE_URL;
  if (baseUrl === undefined || baseUrl === "") {
    throw new Error(
      "Thiếu DATABASE_URL cho test tích hợp. Chạy `docker compose up -d postgres` và tạo .env từ .env.example.",
    );
  }

  const schemaName = `${prefix}_${randomBytes(4).toString("hex")}`;
  const url = new URL(baseUrl);
  url.searchParams.set("schema", schemaName);
  const testUrl = url.toString();

  // shell: true để Windows tìm được prisma.cmd; đối số đều là hằng, không có đầu vào ngoài.
  await run("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: packageDir,
    env: { ...process.env, DATABASE_URL: testUrl },
    shell: process.platform === "win32",
  });

  const prisma = createPrismaClient(testUrl);
  return {
    prisma,
    schemaName,
    drop: async () => {
      await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      await prisma.$disconnect();
    },
  };
}
