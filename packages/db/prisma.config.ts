import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { defineConfig } from "prisma/config";

// Prisma 7 không tự nạp .env. Giống `pnpm dev` của các app, nạp .env ở gốc repo khi có;
// biến đã đặt trong shell (CI, GitHub Environments, test tích hợp) được ưu tiên, không bị ghi đè.
const rootEnv = new URL("../../.env", import.meta.url);
if (existsSync(rootEnv)) {
  for (const [key, value] of Object.entries(parseEnv(readFileSync(rootEnv, "utf8")))) {
    process.env[key] ??= value;
  }
}

// Không có DATABASE_URL thì `prisma validate`/`format`/`generate` vẫn chạy; lệnh cần CSDL báo thiếu URL.
// Riêng `prisma migrate diff` khi thiếu biến này thoát mã 0 mà không in gì (Prisma 7.10).
const databaseUrl = process.env.DATABASE_URL;

export default defineConfig({
  // Thư mục, mỗi miền một tệp (T-242, ADR-29).
  schema: "prisma/schema",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});
