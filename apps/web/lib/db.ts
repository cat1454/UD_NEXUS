import { ConfigError } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";

// Một Prisma Client mỗi tiến trình. Giữ trên globalThis để `next dev` nạp lại module không mở thêm pool.
const holder = globalThis as typeof globalThis & { udNexusPrisma?: PrismaClient };

/** Prisma Client dùng chung của Web; tạo khi cần lần đầu để `next build` không đòi DATABASE_URL. */
export function getPrisma(): PrismaClient {
  if (holder.udNexusPrisma !== undefined) return holder.udNexusPrisma;
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl === undefined || databaseUrl === "") {
    throw new ConfigError(
      "Thiếu DATABASE_URL.",
      "Tạo .env từ .env.example rồi chạy `docker compose up -d postgres`.",
    );
  }
  holder.udNexusPrisma = createPrismaClient(databaseUrl);
  return holder.udNexusPrisma;
}
