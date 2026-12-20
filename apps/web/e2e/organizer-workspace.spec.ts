import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

async function expectNoHorizontalOverflow(page: Page) {
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);
  }
}

test("SC-24/25 quản trị và giám sát đội, không lộ bản nháp cho sinh viên", async ({
  page,
  baseURL,
}, info) => {
  test.skip(
    info.project.name !== "chromium-desktop",
    "Kiểm tra nhiều kích thước màn hình trong một ca desktop",
  );
  const url = process.env.DATABASE_URL;
  if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");
  const db = createPrismaClient(url);
  try {
    const factories = createTestFactories(db);
    const organizer = await factories.user({ systemRole: "STAFF" });
    const student = await factories.user({ systemRole: "STUDENT" });
    const unit = await factories.organizerUnit({ contactUserId: organizer.id, status: "APPROVED" });
    await db.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
    });
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: organizer.id,
      slug: `organizer-workspace-${randomUUID()}`,
      title: "Cuộc thi bản nháp T-076",
      status: "DRAFT",
    });
    await db.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng hồ sơ",
        status: "UPCOMING",
        opensAt: new Date(Date.now() + 60 * 60 * 1000),
        submissionDeadline: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    const session = await createSession(db, {
      userId: organizer.id,
      systemRole: organizer.systemRole,
      now: new Date(),
      userAgent: "Playwright T-076",
    });
    if (!session) throw new Error("Không tạo được phiên BTC cho E2E");
    await page.context().addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

    const detailResponse = await page.goto(`/organizer/competitions/${competition.id}`);
    expect(detailResponse?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { level: 1, name: "Cuộc thi bản nháp T-076" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Vòng 1: Vòng hồ sơ" })).toBeVisible();
    await expectNoWcagViolations(page, info);
    await expectNoHorizontalOverflow(page);

    await page.screenshot({ path: info.outputPath("t-076-sc24-admin-1280.png"), fullPage: true });

    await page.goto(`/organizer/competitions/${competition.id}/teams`);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole("tab", { name: "Giám sát đội" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Cuộc thi bản nháp T-076" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Danh sách đội" })).toBeVisible();
    await expect(page.getByText("Không có đội phù hợp với nhóm và bộ lọc hiện tại.")).toBeVisible();
    await expectNoWcagViolations(page, info);
    await expectNoHorizontalOverflow(page);

    await page.screenshot({
      path: info.outputPath("t-076-sc25-team-monitor-1280.png"),
      fullPage: true,
    });

    const studentSession = await createSession(db, {
      userId: student.id,
      systemRole: student.systemRole,
      now: new Date(),
      userAgent: "Playwright T-076 student privacy",
    });
    if (!studentSession) throw new Error("Không tạo được phiên sinh viên cho E2E");
    await page.context().clearCookies();
    await page
      .context()
      .addCookies([{ name: SESSION_COOKIE, value: studentSession.token, url: baseURL }]);
    const hiddenResponse = await page.goto(`/organizer/competitions/${competition.id}`);
    expect(hiddenResponse?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Cuộc thi bản nháp T-076" })).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});
