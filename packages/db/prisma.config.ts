import { defineConfig } from "prisma/config";

// DATABASE_URL lấy từ biến môi trường (.env cục bộ ở T-009, GitHub Environments ở CI/staging).
// Không có biến này thì `prisma validate`/`format` vẫn chạy; lệnh cần CSDL sẽ báo thiếu URL.
const databaseUrl = process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});
