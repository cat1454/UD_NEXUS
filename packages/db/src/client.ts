import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "./generated/prisma/client";

export { PrismaClient };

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
 * Tạo Prisma Client kết nối PostgreSQL qua driver adapter `pg` (Prisma 7 bắt buộc dùng adapter).
 * Tham số `?schema=` trong URL được chuyển sang adapter vì thư viện `pg` không đọc tham số này.
 */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  const url = parseDatabaseUrl(databaseUrl);
  const schema = url.searchParams.get("schema") ?? undefined;
  url.searchParams.delete("schema");

  const adapter = new PrismaPg({ connectionString: url.toString() }, schema ? { schema } : {});
  return new PrismaClient({ adapter });
}
