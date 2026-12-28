// E2E và kiểm tra tiếp cận (axe WCAG 2.2 AA) cho Trang chủ sau đăng nhập tại /home (T-420).
import { randomUUID } from "node:crypto";

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

async function safeCleanup(tasks: Array<() => Promise<unknown>>) {
  for (const task of tasks) {
    try {
      await task();
    } catch {
      // Tiếp tục dọn các bản ghi còn lại và luôn ngắt kết nối DB.
    }
  }
}

function skipTablet(testInfo: TestInfo) {
  test.skip(
    testInfo.project.name === "chromium-tablet-touch",
    "T-420 kiểm khung 375 px và 1280 px",
  );
}

test.describe("T-420 Trang chủ sau đăng nhập (/home)", () => {
  test("khách vào /home chuyển sang đăng nhập, trang / vẫn là trang giới thiệu", async ({
    page,
  }, testInfo) => {
    skipTablet(testInfo);

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "UD_NEXUS" })).toBeVisible();

    await page.goto("/home");
    await expect.poll(() => new URL(page.url()).pathname).toBe("/login");
    expect(new URL(page.url()).searchParams.get("returnTo")).toBe("/home");
  });

  test.describe("luồng có phiên đăng nhập", () => {
    test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL thử nghiệm riêng");

    test("tài khoản bị khóa không vào được /home", async ({ page, baseURL }, testInfo) => {
      skipTablet(testInfo);
      const url = process.env.DATABASE_URL;
      if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");

      const db = createPrismaClient(url);
      let userId: string | null = null;
      let universityId: string | null = null;
      try {
        const factory = createTestFactories(db);
        const university = await factory.university();
        universityId = university.id;
        const user = await factory.user({
          systemRole: "STUDENT",
          accountStatus: "SUSPENDED",
          verificationStatus: "DOMAIN_VERIFIED",
          universityId: university.id,
        });
        userId = user.id;
        const session = await createSession(db, {
          userId: user.id,
          systemRole: "STUDENT",
          now: new Date(),
          userAgent: "Playwright-T420-Suspended",
        });
        await page
          .context()
          .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

        await page.goto("/home");
        await expect.poll(() => new URL(page.url()).pathname).toBe("/login");
        await expect(page.getByRole("heading", { level: 1, name: "Trang chủ" })).toHaveCount(0);
      } finally {
        await safeCleanup([
          async () => {
            if (userId) await db.authSession.deleteMany({ where: { userId } });
          },
          async () => {
            if (userId) await db.user.delete({ where: { id: userId } });
          },
          async () => {
            if (universityId) await db.university.delete({ where: { id: universityId } });
          },
          async () => {
            await db.$disconnect();
          },
        ]);
      }
    });

    test("sinh viên mở /home bằng logo, xem đội, hạn nộp, cuộc thi và đạt axe", async ({
      page,
      baseURL,
    }, testInfo) => {
      skipTablet(testInfo);
      const url = process.env.DATABASE_URL;
      if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");

      const db = createPrismaClient(url);
      let userId: string | null = null;
      let organizerId: string | null = null;
      let universityId: string | null = null;
      let unitId: string | null = null;
      let competitionId: string | null = null;
      let teamId: string | null = null;
      try {
        const factory = createTestFactories(db);
        const university = await factory.university();
        universityId = university.id;
        const organizer = await factory.user({
          systemRole: "STAFF",
          verificationStatus: "DOMAIN_VERIFIED",
          universityId: university.id,
        });
        organizerId = organizer.id;
        const student = await factory.user({
          systemRole: "STUDENT",
          fullName: "Sinh Viên Thử Nghiệm",
          verificationStatus: "DOMAIN_VERIFIED",
          universityId: university.id,
        });
        userId = student.id;
        const unit = await db.organizerUnit.create({
          data: {
            universityId: university.id,
            name: `CLB Thử Nghiệm ${randomUUID().slice(0, 6)}`,
            unitType: "CLUB",
            contactUserId: organizer.id,
            status: "APPROVED",
            contactName: "Ban tổ chức",
            contactEmail: `btc-${randomUUID().slice(0, 6)}@udn.vn`,
          },
        });
        unitId = unit.id;
        const comp = await db.competition.create({
          data: {
            organizerUnitId: unit.id,
            slug: `e2e-home-${randomUUID().slice(0, 8)}`,
            title: "Hackathon Sáng Tạo 2027",
            template: "HACKATHON_48H",
            status: "PUBLISHED",
            field: "Công nghệ",
            registrationDeadline: new Date(Date.now() + 10 * 86_400_000),
            minTeamSize: 2,
            maxTeamSize: 5,
            minUniversities: 1,
            createdById: organizer.id,
          },
        });
        competitionId = comp.id;
        const team = await db.team.create({
          data: {
            competitionId: comp.id,
            name: "Đội Tiên Phong E2E",
            status: "RECRUITING",
            source: "DIRECT",
          },
        });
        teamId = team.id;
        await db.teamMember.create({
          data: {
            teamId: team.id,
            competitionId: comp.id,
            userId: student.id,
            universityId: university.id,
            role: "LEADER",
          },
        });
        const session = await createSession(db, {
          userId: student.id,
          systemRole: "STUDENT",
          now: new Date(),
          userAgent: "Playwright-T420-Student",
        });
        await page
          .context()
          .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);

        const deadlineIso = new Date(Date.now() + 48 * 3_600_000).toISOString();
        const roundId = randomUUID();
        await page.route("**/api/v1/notifications?*", (r) =>
          r.fulfill({ json: { unreadCount: 0, data: [] } }),
        );
        await page.route("**/api/v1/me/submission-deadlines?*", (r) =>
          r.fulfill({
            json: {
              data: [
                {
                  teamId: team.id,
                  teamName: team.name,
                  competitionId: comp.id,
                  competitionTitle: comp.title,
                  roundId,
                  roundName: "Vòng ý tưởng",
                  submissionDeadline: deadlineIso,
                  state: "DRAFT",
                },
              ],
            },
          }),
        );
        await page.route("**/api/v1/competitions?*", (r) =>
          r.fulfill({
            json: {
              data: [
                {
                  id: comp.id,
                  slug: comp.slug,
                  title: comp.title,
                  template: "HACKATHON_48H",
                  status: "PUBLISHED",
                  field: "Công nghệ",
                  registrationDeadline: new Date(Date.now() + 10 * 86_400_000).toISOString(),
                  interSchoolRequirement: { minTeamSize: 2, maxTeamSize: 5, minUniversities: 1 },
                  organizerUnit: {
                    id: unit.id,
                    name: unit.name,
                    unitType: "CLUB",
                    university: { id: university.id, code: university.code, name: university.name },
                  },
                  nextDropSessionAt: null,
                },
              ],
              meta: { page: 1, size: 10, total: 1, totalPages: 1 },
            },
          }),
        );

        await page.goto("/feed");
        const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
        await expect(nav.getByRole("link", { name: "Trang chủ" })).toHaveCount(0);

        const brandLink = page
          .getByRole("banner")
          .getByRole("link", { name: /Tuổi trẻ Đại học Đà Nẵng — Trang chủ/ });
        await expect(brandLink).toHaveAttribute("href", "/home");
        if (testInfo.project.name === "chromium-desktop") {
          await brandLink.hover();
          await expect(brandLink.locator("[data-nav-tip]")).toHaveCSS("opacity", "1");
        }
        await brandLink.click();
        await expect.poll(() => new URL(page.url()).pathname).toBe("/home");
        await expect(page.getByRole("heading", { level: 1, name: "Trang chủ" })).toBeVisible();
        await expect(page.getByText("Đội Tiên Phong E2E").first()).toBeVisible();
        await expect(page.getByText("Vòng ý tưởng").last()).toBeVisible();
        await expect(page.getByRole("region", { name: "Cuộc thi đang mở" })).toContainText(
          "Hackathon Sáng Tạo 2027",
        );

        // Chuyển sang /competitions rồi bấm logo/tên thương hiệu lại về /home
        await page.goto("/competitions");
        await page
          .getByRole("banner")
          .getByRole("link", { name: /Tuổi trẻ Đại học Đà Nẵng — Trang chủ/ })
          .click();
        await expect.poll(() => new URL(page.url()).pathname).toBe("/home");
        await expectNoHorizontalOverflow(page);
        await expectNoWcagViolations(page, testInfo);
      } finally {
        await safeCleanup([
          async () => {
            if (teamId) await db.teamMember.deleteMany({ where: { teamId } });
          },
          async () => {
            if (teamId) await db.team.delete({ where: { id: teamId } });
          },
          async () => {
            if (competitionId) await db.competition.delete({ where: { id: competitionId } });
          },
          async () => {
            if (unitId) await db.organizerUnit.delete({ where: { id: unitId } });
          },
          async () => {
            if (userId) await db.authSession.deleteMany({ where: { userId } });
          },
          async () => {
            if (userId) await db.user.delete({ where: { id: userId } });
          },
          async () => {
            if (organizerId) await db.user.delete({ where: { id: organizerId } });
          },
          async () => {
            if (universityId) await db.university.delete({ where: { id: universityId } });
          },
          async () => {
            await db.$disconnect();
          },
        ]);
      }
    });

    test("sinh viên thấy đủ trạng thái tải, trống và lỗi trên /home", async ({
      page,
      baseURL,
    }, testInfo) => {
      skipTablet(testInfo);
      const url = process.env.DATABASE_URL;
      if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");

      const db = createPrismaClient(url);
      let userId: string | null = null;
      let universityId: string | null = null;
      let releaseLoading!: () => void;
      const loadingGate = new Promise<void>((resolve) => {
        releaseLoading = resolve;
      });
      try {
        const factory = createTestFactories(db);
        const university = await factory.university();
        universityId = university.id;
        const student = await factory.user({
          systemRole: "STUDENT",
          verificationStatus: "DOMAIN_VERIFIED",
          universityId: university.id,
        });
        userId = student.id;
        const session = await createSession(db, {
          userId: student.id,
          systemRole: "STUDENT",
          now: new Date(),
          userAgent: "Playwright-T420-States",
        });
        await page
          .context()
          .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
        await page.route("**/api/v1/notifications?*", (r) =>
          r.fulfill({ json: { unreadCount: 0, data: [] } }),
        );

        let mode: "loading" | "empty" | "error" = "loading";
        await page.route("**/api/v1/me/submission-deadlines?*", async (r) => {
          if (mode === "loading") {
            await loadingGate;
            await r.fulfill({ json: { data: [] } });
          } else if (mode === "error") {
            await r.fulfill({ status: 500, json: { message: "Lỗi máy chủ thử nghiệm." } });
          } else {
            await r.fulfill({ json: { data: [] } });
          }
        });
        await page.route("**/api/v1/competitions?*", async (r) => {
          if (mode === "loading") {
            await loadingGate;
            await r.fulfill({ json: { data: [], meta: { page: 1, totalPages: 1 } } });
          } else if (mode === "error") {
            await r.fulfill({ status: 500, json: { message: "Lỗi máy chủ." } });
          } else {
            await r.fulfill({ json: { data: [], meta: { page: 1, totalPages: 1 } } });
          }
        });

        await page.goto("/home");
        await expect(page.getByText("Đang tải hạn nộp gần nhất")).toBeVisible();
        await expect(page.getByText("Đang tải cuộc thi đang mở")).toBeVisible();

        mode = "empty";
        releaseLoading();
        await expect(page.getByText("Chưa có hạn nộp bài nào sắp tới")).toBeVisible();
        await expect(page.getByText("Bạn chưa vào đội thi nào")).toBeVisible();
        await expect(page.getByText("Hiện chưa có cuộc thi nào đang mở đăng ký")).toBeVisible();

        mode = "error";
        await page.goto("/home");
        await expect(page.getByText("Không tải được hạn nộp bài")).toBeVisible();
        await expect(page.getByText("Không tải được cuộc thi đang mở")).toBeVisible();
        mode = "empty";
        await page.getByRole("button", { name: "Thử lại" }).first().click();
        await expect(page.getByText("Chưa có hạn nộp bài nào sắp tới")).toBeVisible();
      } finally {
        releaseLoading();
        await safeCleanup([
          async () => {
            if (userId) await db.authSession.deleteMany({ where: { userId } });
          },
          async () => {
            if (userId) await db.user.delete({ where: { id: userId } });
          },
          async () => {
            if (universityId) await db.university.delete({ where: { id: universityId } });
          },
          async () => {
            await db.$disconnect();
          },
        ]);
      }
    });

    test("quản trị viên và ban tổ chức thấy lối tắt không gian làm việc và đạt axe", async ({
      page,
      baseURL,
    }, testInfo) => {
      skipTablet(testInfo);
      const url = process.env.DATABASE_URL;
      if (!url || !baseURL) throw new Error("Thiếu DATABASE_URL hoặc baseURL cho E2E");

      const db = createPrismaClient(url);
      let userId: string | null = null;
      let universityId: string | null = null;
      let unitId: string | null = null;
      try {
        const factory = createTestFactories(db);
        const university = await factory.university();
        universityId = university.id;
        const user = await factory.user({
          systemRole: "ADMIN",
          fullName: "Quản Trị Thử Nghiệm",
          verificationStatus: "DOMAIN_VERIFIED",
          universityId: university.id,
        });
        userId = user.id;
        const unit = await db.organizerUnit.create({
          data: {
            universityId: university.id,
            name: `Đơn Vị Thử Nghiệm ${randomUUID().slice(0, 6)}`,
            unitType: "YOUTH_UNION",
            contactUserId: user.id,
            status: "APPROVED",
            contactName: "Quản Trị",
            contactEmail: `admin-${randomUUID().slice(0, 6)}@udn.vn`,
          },
        });
        unitId = unit.id;
        await db.organizerMember.create({
          data: { organizerUnitId: unit.id, userId: user.id, role: "LEAD" },
        });
        const session = await createSession(db, {
          userId: user.id,
          systemRole: "ADMIN",
          now: new Date(),
          userAgent: "Playwright-T420-Admin",
        });
        await page
          .context()
          .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
        await page.route("**/api/v1/notifications?*", (r) =>
          r.fulfill({ json: { unreadCount: 0, data: [] } }),
        );

        await page.goto("/admin");
        await page
          .getByRole("banner")
          .getByRole("link", { name: /Tuổi trẻ Đại học Đà Nẵng — Trang chủ/ })
          .click();
        await expect.poll(() => new URL(page.url()).pathname).toBe("/home");
        await expect(
          page.getByRole("heading", { level: 2, name: "Không gian làm việc của bạn" }),
        ).toBeVisible();
        await expect(page.getByRole("main").locator('a[href="/admin"]').first()).toBeVisible();
        await expect(page.getByRole("main").locator('a[href="/organizer"]').first()).toBeVisible();
        await expectNoHorizontalOverflow(page);
        await expectNoWcagViolations(page, testInfo);
      } finally {
        await safeCleanup([
          async () => {
            if (unitId) await db.organizerMember.deleteMany({ where: { organizerUnitId: unitId } });
          },
          async () => {
            if (unitId) await db.organizerUnit.delete({ where: { id: unitId } });
          },
          async () => {
            if (userId) await db.authSession.deleteMany({ where: { userId } });
          },
          async () => {
            if (userId) await db.user.delete({ where: { id: userId } });
          },
          async () => {
            if (universityId) await db.university.delete({ where: { id: universityId } });
          },
          async () => {
            await db.$disconnect();
          },
        ]);
      }
    });
  });
});
