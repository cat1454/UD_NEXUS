// Điểm vào của `pnpm --filter @ud-nexus/db db:seed:demo`.
// Nạp .env ở gốc repo nếu thiếu DATABASE_URL (giống prisma.config.ts), kiểm tra khóa an toàn
// ALLOW_DEMO_SEED=true (chặn chạy nhầm lên production nexus.udn.vn), hỗ trợ --reset và --with-live-room.
// Một lệnh dựng đủ dữ liệu demo (T-121): cuộc thi mẫu ở mọi trạng thái kèm đội, bài nộp, phiếu chấm, kết quả,
// rồi tới kịch bản sinh viên (T-383) có đội, bài đăng Bảng tin và Phiên ghép đội.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

import { createPrismaClient } from "../src/client";
import {
  readStudentDemoOptions,
  resetStudentDemoScenario,
  seedStudentDemoScenario,
} from "../src/seed/demo-student-flow";
import { readSeedOptions } from "../src/seed/options";
import { seedDatabase } from "../src/seed/seed";

const rootEnv = new URL("../../../.env", import.meta.url);
if (!process.env.DATABASE_URL && existsSync(rootEnv)) {
  for (const [key, value] of Object.entries(parseEnv(readFileSync(rootEnv, "utf8")))) {
    process.env[key] ??= value;
  }
}

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error(
    "Thiếu DATABASE_URL. Tạo .env từ .env.example ở gốc repo hoặc đặt biến trước khi chạy seed demo.",
  );
  process.exit(1);
}

let prisma: ReturnType<typeof createPrismaClient> | undefined;
try {
  const options = readStudentDemoOptions(process.env, process.argv.slice(2));
  const { includeDemoAccounts } = readSeedOptions(process.env);
  prisma = createPrismaClient(databaseUrl);

  if (options.reset) {
    await resetStudentDemoScenario(prisma);
    console.info("Đã dọn dữ liệu demo cũ (giữ nguyên tài khoản thật và seed nền).");
  }

  if (includeDemoAccounts) {
    const { demoCompetitions } = await seedDatabase(prisma, {
      includeDemoAccounts,
      includeDemoCompetitions: true,
    });
    console.info(`Đã dựng ${demoCompetitions} cuộc thi mẫu cho Ban tổ chức và Giám khảo.`);
  } else {
    console.info("Bỏ qua cuộc thi mẫu vì cần tài khoản mẫu. Đặt SEED_DEMO_ACCOUNTS=true để có.");
  }

  const summary = await seedStudentDemoScenario(prisma, options);
  const baseOrigin = process.env.WEB_ORIGIN?.trim().replace(/\/+$/, "") || "http://localhost:3000";

  console.info(`\n=== Seed demo luồng sinh viên thành công (chế độ: ${summary.mode}) ===`);
  console.info("Tài khoản gắn vai trò:");
  for (const actor of summary.actors) {
    console.info(
      `  - ${actor.role}: ${actor.fullName} <${actor.email}> [${actor.universityCode}, ${actor.source}]`,
    );
  }
  if (summary.verifiedUsers.length > 0) {
    console.info("\nTài khoản thật trong danh sách xác minh:");
    for (const user of summary.verifiedUsers) {
      console.info(`  - ${user.fullName} <${user.email}> [${user.universityCode}]`);
    }
  }
  for (const warning of summary.consentWarnings) {
    console.info(`Cảnh báo: ${warning}`);
  }
  console.info("\nMã mời đội thi:");
  console.info(
    `  - Đội BKSHARK Pioneer (BKSHARK 2027, RECRUITING — nhập ở /teams/join để lên ELIGIBLE): ${summary.inviteCodes.teamBkshark}`,
  );
  console.info(
    `  - Đội B (Smart Da Nang Hackathon, RECRUITING — nhập ở /teams/join để lên ELIGIBLE): ${summary.inviteCodes.teamB}`,
  );
  console.info(`  - Đội A (ELIGIBLE — sẵn bài nộp nháp v2): ${summary.inviteCodes.teamA}`);
  console.info("\nKhung giờ Phiên ghép đội BKSHARK 2027 (18:00–24:00 UTC+7, 0 NPC đăng ký sẵn):");
  for (const slot of summary.bksharkEveningSlots) {
    console.info(`  - ${slot.labelVn} | sessionId=${slot.sessionId} (${slot.startsAt})`);
  }
  console.info("\nKhung giờ Phiên ghép đội BKSHARK 2027 (08:00–12:00 UTC+7, 0 NPC đăng ký sẵn):");
  for (const slot of summary.bksharkMorningSlots) {
    console.info(`  - ${slot.labelVn} | sessionId=${slot.sessionId} (${slot.startsAt})`);
  }
  console.info("\nĐường dẫn demo nhanh:");
  for (const path of summary.paths) {
    console.info(`  - ${baseOrigin}${path}`);
  }
} catch (error: unknown) {
  console.error("Seed demo thất bại:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma?.$disconnect();
}
