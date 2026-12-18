import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { createSession, SESSION_COOKIE } from "../lib/auth/session";

// Chỉ bật trên PostgreSQL và Redis thử nghiệm dùng một lần, đã chạy db:migrate:deploy.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

for (const { action, path, heading } of [
  { action: "Đã có đội", path: "/teams/new", heading: "Tạo đội thi mới" },
  { action: "Đăng ký ghép đội", path: "/drop", heading: "Phiên ghép đội" },
]) {
  test(`SC-02: sinh viên chọn “${action}” và mở được ${path}`, async ({ page, baseURL }) => {
    const url = process.env.DATABASE_URL;
    if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");
    const db = createPrismaClient(url);
    try {
      const factory = createTestFactories(db);
      const university = await factory.university();
      const student = await factory.user({
        systemRole: "STUDENT",
        universityId: university.id,
        verificationStatus: "DOMAIN_VERIFIED",
      });
      const unit = await factory.organizerUnit({ status: "APPROVED" });
      const competition = await factory.competition({
        organizerUnitId: unit.id,
        createdById: unit.contactUserId,
        slug: `sc-02-${randomUUID()}`,
        status: "PUBLISHED",
        registrationDeadline: new Date(Date.now() + 86_400_000),
      });
      const session = await createSession(db, {
        userId: student.id,
        systemRole: "STUDENT",
        now: new Date(),
        userAgent: "Playwright",
      });
      await page
        .context()
        .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
      await page.goto(`/competitions/${competition.slug}`);
      await page.getByRole("link", { name: action, exact: true }).click();
      await expect(page).toHaveURL(`${path}?competitionId=${competition.id}`);
      await expect(
        page.getByRole("heading", { level: 1, name: heading, exact: true }),
      ).toBeVisible();
      // SC-13 sẽ thay màn tạm khi triển khai #105.
      if (path === "/drop")
        await expect(page.getByRole("main")).toContainText("Chức năng này chưa mở");
    } finally {
      await db.$disconnect();
    }
  });
}
