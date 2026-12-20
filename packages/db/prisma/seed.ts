// Điểm vào của `pnpm --filter @ud-nexus/db db:seed` (prisma db seed, cấu hình trong prisma.config.ts).
// Luôn seed danh mục trường và tên miền. Tài khoản mẫu chỉ tạo khi SEED_DEMO_ACCOUNTS=true, cuộc thi mẫu
// (T-121) khi có thêm SEED_DEMO_COMPETITIONS=true (cả hai đặt sẵn trong .env.example cho máy cá nhân);
// cả hai bị chặn khi NODE_ENV=production.
import { createPrismaClient } from "../src/client";
import { readSeedOptions } from "../src/seed/options";
import { seedDatabase } from "../src/seed/seed";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error(
    "Thiếu DATABASE_URL. Tạo .env từ .env.example ở gốc repo hoặc đặt biến trước khi chạy seed.",
  );
  process.exit(1);
}

let prisma: ReturnType<typeof createPrismaClient> | undefined;
try {
  const options = readSeedOptions(process.env);
  prisma = createPrismaClient(databaseUrl);
  const summary = await seedDatabase(prisma, options);
  console.info(
    `Seed xong: ${summary.universities} trường, ${summary.emailDomains} tên miền, ` +
      `${summary.demoAccounts} tài khoản mẫu, ${summary.demoCompetitions} cuộc thi mẫu.`,
  );
} catch (error: unknown) {
  console.error("Seed thất bại:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma?.$disconnect();
}
