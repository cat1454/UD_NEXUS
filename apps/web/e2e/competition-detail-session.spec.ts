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
  { action: "Đăng ký ghép đội", path: "/drop", heading: "Phiên ghép đội" },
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
        await expect(page.getByText("3/250 · tối thiểu 40")).toBeVisible();
        // Lỗi nội dung chỉ hiện khi bấm Xác nhận, không báo theo từng phím gõ.
        await expect(page.getByText(/Viết ít nhất 40 ký tự/)).toHaveCount(0);
        await input.fill(statement);
        await input.press("Tab");
        await expect(page.getByRole("button", { name: "Lưu nháp" })).toBeFocused();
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
        await expect(input).toHaveClass(/border-border-control/);
        const emptyId = randomUUID();
        const listing = page.waitForRequest(
          (r) => r.url().includes("drop-sessions?") && r.url().includes(emptyId),
        );
        await page.goto(`/drop?competitionId=${emptyId}`);
        await listing;
        await expect(page.getByText("Chưa có phiên ghép đội sắp tới")).toBeVisible();
        await expect(input).toHaveCount(0);
        await db.competition.update({ where: { id: competition.id }, data: { status: "DRAFT" } });
        const trial = await db.dropSession.create({
          data: {
            competitionId: competition.id,
            isTrial: true,
            startsAt: new Date(Date.now() - 15000),
            status: "SCHEDULED",
            promptSnapshot: "Phiên thử về môi trường đại học",
          },
        });
        await page.clock.setFixedTime(new Date(Date.now() + 180000));
        await page.goto(`/drop?sessionId=${trial.id}`);
        await expect(page.getByRole("heading", { name: trial.promptSnapshot })).toBeVisible();
        await expect(page.getByRole("button", { name: "Xác nhận tham gia" })).toBeVisible();
        const pathApi = `**/drop-sessions/${trial.id}/registrations`;
        await page.route(pathApi, (r) => r.fulfill({ status: 409, json: {} }));
        await page.route(pathApi + "/me", (r) =>
          r.fulfill({
            json: {
              registrationId: trial.id,
              kind: "TEAM",
              teamId: randomUUID(),
              statement: "Bản ở tab khác",
              neededAxis: "BUSINESS_MODEL",
              secondaryAxis: null,
              sessionStatus: "SCHEDULED",
              filterStatus: "ACCEPTED",
              filterReasons: [],
            },
          }),
        );
        await input.fill(statement);
        await page.getByRole("button", { name: "Lưu nháp" }).click();
        await expect(saved).toBeEnabled();
        await expect(page.getByRole("textbox", { name: /Giới thiệu đội/ })).toHaveValue(statement);
        const patch = page.waitForRequest((r) => r.method() === "PATCH");
        await saved.click();
        const body: unknown = (await patch).postDataJSON();
        expect(body).toMatchObject({ statement, neededAxis: "BUSINESS_MODEL" });
        expect(body).not.toHaveProperty("strengthAxis");
        await db.dropSession.update({
          where: { id: trial.id },
          data: { startsAt: new Date(Date.now() - 120_000) },
        });
        await page.reload();
        await expect(page.getByRole("heading", { name: trial.promptSnapshot })).toBeVisible();
        await expect(page.getByRole("button", { name: "Xác nhận tham gia" })).toHaveCount(0);
        await expect(page.getByRole("textbox")).toHaveCount(0);
      }
    } finally {
      await db.$disconnect();
    }
  });
}
