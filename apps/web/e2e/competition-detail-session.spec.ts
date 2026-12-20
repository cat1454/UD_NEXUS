import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

// Chỉ bật trên PostgreSQL và Redis thử nghiệm dùng một lần, đã chạy db:migrate:deploy.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

for (const { action, path, heading } of [
  { action: "Đã có đội", path: "/teams/new", heading: "Tạo đội thi mới" },
  { action: "Đăng ký ghép đội", path: "/drop", heading: "Phiên ghép đội ẩn danh" },
]) {
  test(`SC-02: sinh viên chọn “${action}” và mở được ${path}`, async ({
    page,
    baseURL,
  }, testInfo) => {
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
      if (path === "/drop") {
        await factory.consentRecord({
          userId: student.id,
          purpose: "CHAT_HISTORY",
          policyVersion: CONSENT_POLICY_VERSION,
          grantedAt: new Date(),
        });
        await db.dropSession.create({
          data: {
            competitionId: competition.id,
            startsAt: new Date(Date.now() + 3_600_000),
            status: "SCHEDULED",
            promptSnapshot:
              "Thiết kế giải pháp giảm rác thải nhựa trong ký túc xá sinh viên Đà Nẵng.",
          },
        });
      }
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
      if (path === "/drop") {
        const input = page.getByRole("textbox", { name: /Nhận định của bạn/ });
        const statement =
          "Tôi đề xuất trạm tiếp nước tại mỗi tầng để sinh viên dùng lại bình cá nhân.";
        await input.fill("abc");
        await expect(page.getByText("3/250 ký tự")).toBeVisible();
        await expect(page.getByText(/Viết ít nhất 40 ký tự/)).toBeVisible();
        await input.fill(statement);
        await input.press("Tab");
        await expect(page.getByRole("button", { name: "Lưu nhận định" })).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(page.getByText(/Đã lưu nhận định/)).toBeVisible();
        const saved = page.getByRole("button", { name: "Lưu thay đổi" });
        await expect(saved).toBeEnabled();
        await expect(saved).toBeFocused();
        await expect(saved).toBeInViewport({ ratio: 1 });
        if (testInfo.project.name === "chromium-mobile") {
          const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
          const cancel = page.getByRole("button", { name: "Hủy đăng ký" });
          await expect
            .poll(async () => {
              const button = await cancel.boundingBox();
              const bar = await nav.boundingBox();
              return button && bar && button.y + button.height <= bar.y;
            })
            .toBe(true);
          await expectNoWcagViolations(page, testInfo);
          await testInfo.attach("drop-saved", {
            body: await page.screenshot(),
            contentType: "image/png",
          });
        }
        await page.reload();
        await expect(input).toHaveValue(statement);
      }
    } finally {
      await db.$disconnect();
    }
  });
}
