import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { createSession, deriveCsrfToken, SESSION_COOKIE } from "../lib/auth/session";

import { expectNoWcagViolations, expectNoWcagViolationsFullPage } from "./axe";

const EVIDENCE_DIR = "/tmp/udnexus-pr80-evidence";
const UNIVERSITY_ID = "0194b4d2-8a4f-7b20-9a10-000000000201";
const UUID = (n: number) => `0194b4d2-8a4f-7b20-9a10-${String(n).padStart(12, "0")}`;

async function devLogin(page: Page, account: "admin" | "btc", returnTo: string) {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const response = await page.request.post("/api/v1/auth/dev-login", {
    data: { account, returnTo },
    headers: { origin },
  });
  expect(response.ok(), `dev-login ${account} phải thành công (cần DB seed cục bộ)`).toBe(true);
}

async function tapOrClick(button: Locator, hasTouch: boolean) {
  if (hasTouch) {
    await button.tap();
  } else {
    await button.click();
  }
}

async function expectNoHorizontalOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBe(0);
}

function pagePayload<T>(data: T[], page: number, total: number, size: number) {
  return { data, meta: { page, size, total, totalPages: Math.max(1, Math.ceil(total / size)) } };
}

function unitRow(index: number) {
  return {
    id: UUID(1000 + index),
    universityId: UNIVERSITY_ID,
    university: { id: UNIVERSITY_ID, code: "DUT", name: "Trường Đại học Bách khoa - ĐHĐN" },
    name: `Đơn vị chờ duyệt ${index}`,
    unitType: "CLUB",
    contactName: "Nguyễn Minh",
    contactEmail: `unit${index}@example.com`,
    evidenceUrl: null,
    status: "PENDING",
    reviewNote: null,
    reviewedAt: null,
    createdAt: "2026-12-19T08:00:00.000Z",
    submittedAt: "2026-12-19T08:00:00.000Z",
    parentUnit: { id: UUID(999), name: "Hội Sinh viên trường Bách khoa" },
    autoApproveAt: "2027-01-03T08:00:00.000Z",
    suspendedAt: null,
    suspendedReason: null,
    hasLead: true,
    leadInvitation: null,
  };
}

function userRow(index: number) {
  return {
    id: UUID(2000 + index),
    fullName: `Sinh viên kiểm thử ${index}`,
    email: `student${index}@example.com`,
    studentCode: `102240${String(index).padStart(3, "0")}`,
    verificationStatus: "UNVERIFIED",
    awaitingIdentityUpdate: false,
    universityId: UNIVERSITY_ID,
    university: { id: UNIVERSITY_ID, code: "DUT", name: "Trường Đại học Bách khoa - ĐHĐN" },
    accountStatus: "ACTIVE",
    verifiedById: null,
    verifiedAt: null,
    createdAt: "2026-12-19T08:00:00.000Z",
  };
}

async function mockUniversities(page: Page) {
  await page.route("**/api/v1/universities", (route) =>
    route.fulfill({
      json: [
        { id: UNIVERSITY_ID, code: "DUT", name: "Trường Đại học Bách khoa - ĐHĐN", isActive: true },
      ],
    }),
  );
}

test.describe("QA review #80: phân trang admin", () => {
  test("SC-36: 51 hồ sơ PENDING giữ bộ lọc khi chuyển trang; đổi lọc về trang 1", async ({
    page,
  }, info) => {
    await devLogin(page, "admin", "/admin/units");
    await mockUniversities(page);
    const requests: URL[] = [];
    await page.route("**/api/v1/admin/organizer-units?**", (route) => {
      const url = new URL(route.request().url());
      requests.push(url);
      const p = Number(url.searchParams.get("page") ?? 1);
      return route.fulfill({
        json: pagePayload(
          Array.from({ length: p === 1 ? 50 : 1 }, (_, i) => unitRow((p - 1) * 50 + i + 1)),
          p,
          51,
          50,
        ),
      });
    });
    await page.goto("/admin/units");
    await expect(page.getByText("51 hồ sơ")).toBeVisible();
    await page.getByRole("button", { name: "Trang sau" }).click();
    await expect(page.getByText("Trang 2 / 2 (51 hồ sơ)")).toBeVisible();
    await expect.poll(() => requests.at(-1)?.searchParams.get("status")).toBe("PENDING");
    await page
      .getByRole("group", { name: "Trạng thái hồ sơ" })
      .getByRole("button", { name: "Tất cả" })
      .click();
    await expect.poll(() => requests.at(-1)?.searchParams.get("status")).toBeNull();
    await expect.poll(() => requests.at(-1)?.searchParams.get("page")).toBe("1");
    // Khung cao bằng cả trang để thanh điều hướng cố định không che nút nào khi axe đo vùng chạm.
    await expect(page.getByText("Trang 1 / 2 (51 hồ sơ)")).toBeVisible();
    await page.setViewportSize({
      width: page.viewportSize()!.width,
      height: await page.evaluate(() => document.documentElement.scrollHeight),
    });
    await expectNoWcagViolations(page, info);
  });

  test("SC-36: 51 tài khoản giữ bộ lọc khi chuyển trang; đổi từ khóa về trang 1", async ({
    page,
  }, info) => {
    await devLogin(page, "admin", "/admin/units");
    await mockUniversities(page);
    const requests: URL[] = [];
    await page.route("**/api/v1/admin/users?**", (route) => {
      const url = new URL(route.request().url());
      requests.push(url);
      const p = Number(url.searchParams.get("page") ?? 1);
      return route.fulfill({
        json: pagePayload(
          Array.from({ length: p === 1 ? 50 : 1 }, (_, i) => userRow((p - 1) * 50 + i + 1)),
          p,
          51,
          50,
        ),
      });
    });
    await page.goto("/admin/units");
    await page.getByRole("tab", { name: /^Xác minh sinh viên/ }).click();
    await expect(page.getByText("51 tài khoản")).toBeVisible();
    await page.getByRole("button", { name: "Trang sau" }).click();
    await expect(page.getByText("Trang 2 / 2 (51 tài khoản)")).toBeVisible();
    await expect
      .poll(() => requests.at(-1)?.searchParams.get("verificationStatus"))
      .toBe("UNVERIFIED");
    await page.getByLabel("Tìm theo tên, email hoặc MSSV").fill("Minh");
    await expect.poll(() => requests.at(-1)?.searchParams.get("page")).toBe("1");
    await expectNoWcagViolations(page, info);
  });

  test("SC-37: 101 tên miền giữ bộ lọc khi chuyển trang; lọc lại từ trang 1", async ({
    page,
    hasTouch,
  }, info) => {
    await devLogin(page, "admin", "/admin/email-domains");
    const requests: URL[] = [];
    await page.route("**/api/v1/admin/email-domains?**", (route) => {
      const url = new URL(route.request().url());
      requests.push(url);
      const p = Number(url.searchParams.get("page") ?? 1);
      const count = p === 1 ? 100 : 1;
      const rows = Array.from({ length: count }, (_, i) => ({
        id: UUID(3000 + (p - 1) * 100 + i),
        domain: `domain${(p - 1) * 100 + i}.udn.vn`,
        universityId: UNIVERSITY_ID,
        university: { id: UNIVERSITY_ID, code: "DUT", name: "Đại học Bách khoa", isActive: true },
        accountType: "STUDENT",
        provider: "GOOGLE",
        tenantId: null,
        isActive: true,
        updatedById: null,
        updatedAt: "2026-12-19T08:00:00.000Z",
      }));
      return route.fulfill({ json: pagePayload(rows, p, 101, 100) });
    });
    await page.goto("/admin/email-domains");
    await expect(page.getByText("101 tên miền")).toBeVisible();
    await page.getByLabel("Đăng nhập bằng").selectOption("GOOGLE");
    await expect.poll(() => requests.at(-1)?.searchParams.get("provider")).toBe("GOOGLE");
    await expectNoHorizontalOverflow(page);
    await tapOrClick(page.getByRole("button", { name: "Trang sau" }), hasTouch);
    await expect(page.getByText("Trang 2 / 2 (101 tên miền)")).toBeVisible();
    await expect.poll(() => requests.at(-1)?.searchParams.get("provider")).toBe("GOOGLE");
    await page.getByLabel("Tìm tên miền").fill("dut");
    await expect.poll(() => requests.at(-1)?.searchParams.get("page")).toBe("1");
    await expect(page.getByText("Trang 1 / 2 (101 tên miền)")).toBeVisible();
    // Mobile cuộn tới chân trang để thanh điều hướng về đúng chỗ trong luồng tài liệu. Máy tính về đầu
    // trang: nếu không, một mục của menu bên nằm nửa dưới thanh đầu trang và axe báo nhầm target-size.
    await page.evaluate(() =>
      window.scrollTo(0, innerWidth < 1024 ? document.documentElement.scrollHeight : 0),
    );
    await expectNoWcagViolations(page, info);
  });
});

test.describe("T-080: xét lại hồ sơ và trạng thái tên miền", () => {
  test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng (E2E_TEST_DB=1)");

  for (const field of ["trường", "MSSV"] as const) {
    test(`khóa hồ sơ đã từ chối và mở lại sau khi sinh viên đổi ${field}`, async ({
      page,
      browser,
      baseURL,
      hasTouch,
    }) => {
      const databaseUrl = process.env.DATABASE_URL;
      if (!databaseUrl || !baseURL) throw new Error("Cần DATABASE_URL và baseURL cho E2E");
      const db = createPrismaClient(databaseUrl);
      const factory = createTestFactories(db, { namespace: randomUUID().slice(0, 8) });
      const studentContext = await browser.newContext({ baseURL });
      try {
        const [university, otherUniversity] = await Promise.all([
          factory.university({ isActive: true }),
          factory.university({ isActive: true }),
        ]);
        const student = await factory.user({
          fullName: `Sinh viên xét lại ${randomUUID().slice(0, 8)}`,
          systemRole: "STUDENT",
          universityId: university.id,
          studentCode: "102240001",
          verificationStatus: "UNVERIFIED",
        });
        for (const purpose of ["CORE_PROCESSING", "STUDENT_CODE"]) {
          await factory.consentRecord({
            userId: student.id,
            purpose,
            policyVersion: CONSENT_POLICY_VERSION,
          });
        }
        const studentSession = await createSession(db, {
          userId: student.id,
          systemRole: "STUDENT",
          now: new Date(),
          userAgent: "Playwright T-080",
        });
        await studentContext.addCookies([
          { name: SESSION_COOKIE, value: studentSession.token, url: baseURL },
        ]);
        const updateIdentity = async (universityId: string, studentCode: string) => {
          const response = await studentContext.request.put("/api/v1/me/student-identity", {
            headers: { origin: baseURL, "x-csrf-token": deriveCsrfToken(studentSession.token) },
            data: { universityId, studentCode },
          });
          expect(response.status(), await response.text()).toBe(200);
        };

        await devLogin(page, "admin", "/admin/units");
        await page.goto("/admin/units");
        const openStudentList = async () => {
          await page.getByRole("tab", { name: /Xác minh sinh viên/ }).click();
          await page.getByLabel("Tìm theo tên, email hoặc MSSV").fill(student.fullName);
        };
        const row = page.locator("tr:visible, li:visible").filter({
          has: page.getByText(student.fullName, { exact: true }),
        });
        const verify = row.getByRole("button", { name: "Xác nhận", exact: true });
        const reject = row.getByRole("button", { name: "Từ chối", exact: true });
        const expectLocked = async () => {
          await expect(row.getByText("Đã từ chối · Chờ cập nhật")).toBeVisible();
          await expect(row.getByText("Chờ sinh viên đổi trường hoặc MSSV")).toBeVisible();
          await expect(verify).toHaveCount(0);
          await expect(reject).toHaveCount(0);
        };
        await openStudentList();
        await expect(verify).toBeEnabled();
        await expectNoHorizontalOverflow(page);
        await tapOrClick(reject, hasTouch);
        const dialog = page.getByRole("dialog");
        await dialog.getByLabel(/Lý do đối chiếu/).fill("Thông tin chưa khớp với hồ sơ đối chiếu.");
        await dialog.getByRole("button", { name: "Từ chối sinh viên" }).click();
        await expectLocked();

        await updateIdentity(university.id, "102240001");
        await page.reload();
        await openStudentList();
        await expectLocked();

        await updateIdentity(
          field === "trường" ? otherUniversity.id : university.id,
          field === "MSSV" ? "102240002" : "102240001",
        );
        await page.reload();
        await openStudentList();
        await expect(verify).toBeEnabled();
        await expect(reject).toBeEnabled();
        await expect(row.getByText("Đã từ chối · Chờ cập nhật")).toHaveCount(0);
      } finally {
        await studentContext.close();
        await db.$disconnect();
      }
    });
  }

  test("tên miền hiển thị nhãn và màu huy hiệu theo trạng thái", async ({
    page,
    hasTouch,
  }, info) => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error("Cần DATABASE_URL cho E2E");
    const db = createPrismaClient(databaseUrl);
    const namespace = `t080-${randomUUID().slice(0, 8)}`;
    const factory = createTestFactories(db, { namespace: randomUUID().slice(0, 8) });
    try {
      const university = await factory.university();
      const [active, inactive] = await Promise.all([
        factory.emailDomain({
          universityId: university.id,
          domain: `${namespace}-a.udn.vn`,
          accountType: "STUDENT",
          provider: "GOOGLE",
          isActive: true,
        }),
        factory.emailDomain({
          universityId: university.id,
          domain: `${namespace}-b.udn.vn`,
          accountType: "STAFF",
          provider: "MICROSOFT",
          isActive: false,
        }),
      ]);
      await devLogin(page, "admin", "/admin/email-domains");
      await page.goto("/admin/email-domains");
      await page.getByLabel("Tìm tên miền").fill(namespace);
      for (const [domain, accountType, provider, status, tone] of [
        [active.domain, "Sinh viên", "Google Workspace", "Đang bật", "success"],
        [inactive.domain, "Cán bộ, giảng viên", "Microsoft 365", "Đã tắt", "muted"],
      ] as const) {
        const row = page.locator("tr:visible, li:visible").filter({ hasText: domain });
        await expect(row.getByText(accountType, { exact: true })).toBeVisible();
        await expect(row.getByText(provider, { exact: true })).toBeVisible();
        const badge = row.getByText(status, { exact: true });
        await expect(badge).toHaveAttribute("data-tone", tone);
        await expect(badge.locator("svg")).toHaveAttribute("aria-hidden", "true");
      }
      const expectOptions = async (scope: Page | Locator) => {
        await expect(scope.getByLabel("Dùng cho").locator('option[value="STUDENT"]')).toHaveText(
          "Sinh viên",
        );
        await expect(scope.getByLabel("Dùng cho").locator('option[value="STAFF"]')).toHaveText(
          "Cán bộ, giảng viên",
        );
        await expect(
          scope.getByLabel("Đăng nhập bằng").locator('option[value="GOOGLE"]'),
        ).toHaveText("Google Workspace");
        await expect(
          scope.getByLabel("Đăng nhập bằng").locator('option[value="MICROSOFT"]'),
        ).toHaveText("Microsoft 365");
      };
      await expectOptions(page);
      await expectNoHorizontalOverflow(page);
      await page.getByRole("button", { name: "Thêm tên miền" }).click();
      await expectOptions(page.getByRole("dialog"));
      await page.keyboard.press("Escape");
      const edit = page
        .locator("tr:visible, li:visible")
        .filter({ hasText: inactive.domain })
        .getByRole("button", { name: /^Sửa/ });
      await tapOrClick(edit, hasTouch);
      await expectOptions(page.getByRole("dialog"));
      await page.keyboard.press("Escape");

      // Chuyển sang giảng viên thì hỏi lại; Hủy trả về biểu mẫu, có sinh viên đang dùng thì bị chặn (ADR-57).
      await factory.user({
        verificationStatus: "DOMAIN_VERIFIED",
        schoolEmail: `sv@${active.domain}`,
      });
      const editActive = page
        .locator("tr:visible, li:visible")
        .filter({ hasText: active.domain })
        .getByRole("button", { name: /^Sửa/ });
      await tapOrClick(editActive, hasTouch);
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Dùng cho").selectOption("STAFF");
      await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
      await expect(dialog.getByText("tự thành giảng viên")).toBeVisible();
      await expectNoWcagViolations(page, info);
      await dialog.getByRole("button", { name: "Hủy" }).click();
      await expect(dialog.getByLabel("Dùng cho")).toHaveValue("STAFF");
      await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
      await dialog.getByRole("button", { name: "Dùng cho giảng viên" }).click();
      await expect(dialog.getByText(/Đang có 1 tài khoản sinh viên/)).toBeVisible();
      const saved = await db.emailDomain.findUniqueOrThrow({ where: { id: active.id } });
      expect(saved.accountType).toBe("STUDENT");
    } finally {
      await db.$disconnect();
    }
  });
});

const organizerTest = test.extend<{ competitionCount: number }>({
  competitionCount: [1, { option: true }],
  page: async ({ page, baseURL, competitionCount }, runTest) => {
    test.skip(process.env.E2E_TEST_DB !== "1", "Cần CSDL E2E riêng (E2E_TEST_DB=1)");
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl || !baseURL) throw new Error("Cần DATABASE_URL và baseURL cho E2E");
    const db = createPrismaClient(databaseUrl);
    const factory = createTestFactories(db, { namespace: `p80${randomUUID().slice(0, 7)}` });
    let unitId: string | undefined;
    let userId: string | undefined;
    let adminId: string | undefined;
    let universityId: string | undefined;
    try {
      const [university, member, admin] = await Promise.all([
        factory.university(),
        factory.user({ systemRole: "STAFF" }),
        factory.user({ systemRole: "ADMIN" }),
      ]);
      universityId = university.id;
      userId = member.id;
      adminId = admin.id;
      const unit = await factory.organizerUnit({
        universityId: university.id,
        contactUserId: member.id,
        status: "APPROVED",
      });
      unitId = unit.id;
      await db.organizerMember.create({
        data: { organizerUnitId: unit.id, userId: member.id, role: "LEAD", addedById: admin.id },
      });
      await Promise.all(
        Array.from({ length: competitionCount }, (_, index) =>
          factory.competition({
            organizerUnitId: unit.id,
            createdById: member.id,
            status: "PUBLISHED",
            title: `SC-80 cuộc thi ${String(index + 1).padStart(2, "0")}`,
          }),
        ),
      );
      const session = await createSession(db, {
        userId: member.id,
        systemRole: "STAFF",
        now: new Date(),
        userAgent: "Playwright SC-80",
      });
      await page
        .context()
        .addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
      await runTest(page);
    } finally {
      if (unitId) {
        await db.competition.deleteMany({ where: { organizerUnitId: unitId } });
        await db.organizerMember.deleteMany({ where: { organizerUnitId: unitId } });
        await db.organizerUnit.deleteMany({ where: { id: unitId } });
      }
      if (userId) await db.user.deleteMany({ where: { id: userId } });
      if (adminId) await db.user.deleteMany({ where: { id: adminId } });
      if (universityId) await db.university.deleteMany({ where: { id: universityId } });
      await db.$disconnect();
    }
  },
});

organizerTest.describe("SC-80", () => {
  organizerTest.use({ competitionCount: 21 });
  organizerTest("/organizer: hiển thị đủ 21 cuộc thi qua hai trang", async ({ page }, info) => {
    await page.goto("/organizer");
    const competitionList = page.locator(
      'section[aria-labelledby="organizer-competitions-heading"]',
    );
    await expect(page.getByText("Trang 1 / 2 (21 cuộc thi)")).toBeVisible();
    await expect(competitionList.getByRole("link", { name: /^Quản trị / })).toHaveCount(20);
    await page.getByRole("link", { name: "Trang sau" }).click();
    await expect(page.getByText("Trang 2 / 2 (21 cuộc thi)")).toBeVisible();
    await expect(competitionList.getByRole("link", { name: /^Quản trị / })).toHaveCount(1);
    await expectNoWcagViolationsFullPage(page, info);
  });
});

function studentRow(index: number) {
  return {
    userId: UUID(4000 + index),
    fullName: index === 21 ? "Sinh viên cuối trang 2" : `Sinh viên ${index}`,
    email: `sv${index}@gmail.com`,
    studentCode: `10224${String(index).padStart(4, "0")}`,
    verificationStatus: "UNVERIFIED",
    universityId: UNIVERSITY_ID,
    university: { id: UNIVERSITY_ID, code: "DUT", name: "Trường Đại học Bách khoa - ĐHĐN" },
    team: {
      id: UUID(5000 + index),
      name: `Đội ${index}`,
      status: "RECRUITING",
      memberRole: "MEMBER",
      joinedAt: "2026-12-19T08:00:00.000Z",
    },
  };
}

organizerTest.describe("QA review #80: thẩm định sinh viên SC-25", () => {
  organizerTest(
    "21 → 20 tự lùi về trang 1 sau khi xác nhận sinh viên cuối trang 2",
    async ({ page }, info) => {
      await page.goto("/organizer");
      const teamsLink = page.getByRole("link", { name: /Xác minh sinh viên/ }).first();
      await expect(teamsLink).toBeVisible();
      const href = await teamsLink.getAttribute("href");
      expect(href).toContain("/organizer/competitions/");
      const endpoint = "**/api/v1/organizer/competitions/*/unverified-students*";
      let remaining = 21;
      await page.route(endpoint, (route) => {
        const url = new URL(route.request().url());
        const p = Number(url.searchParams.get("page") ?? 1);
        const start = (p - 1) * 20 + 1;
        const rows =
          start > remaining
            ? []
            : Array.from({ length: Math.min(20, remaining - start + 1) }, (_, i) =>
                studentRow(start + i),
              );
        return route.fulfill({ json: pagePayload(rows, p, remaining, 20) });
      });
      await page.goto(href!);
      await page.getByRole("button", { name: "Trang sau" }).click();
      const verifyLastStudent = page.getByRole("button", {
        name: "Xác nhận sinh viên Sinh viên cuối trang 2",
      });
      await expect(verifyLastStudent).toBeVisible();
      await verifyLastStudent.click();
      await page.route("**/api/v1/auth/session", (route) =>
        route.fulfill({ json: { csrfToken: "e2e-csrf" } }),
      );
      await page.route(
        "**/api/v1/organizer/competitions/*/students/*/verification",
        async (route) => {
          remaining = 20;
          await route.fulfill({
            json: { userId: UUID(4021), verificationStatus: "MANUALLY_VERIFIED" },
          });
        },
      );
      // Install mutation routes before submitting (the decision click above only opens the dialog).
      await page.getByRole("dialog").getByRole("button", { name: "Xác nhận sinh viên" }).click();
      await expect(
        page.getByRole("button", { name: "Xác nhận sinh viên Sinh viên 1", exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "Trang sau" })).toHaveCount(0);
      await expect(verifyLastStudent).toHaveCount(0);
      await expectNoWcagViolations(page, info);
      await fs.mkdir(EVIDENCE_DIR, { recursive: true });
      if (info.project.name === "chromium-desktop") {
        await page.screenshot({
          path: path.join(EVIDENCE_DIR, "sc25-20-students-page-1.png"),
          fullPage: true,
        });
      }
    },
  );

  organizerTest(
    "mất mạng ở bước CSRF hiện lỗi, giữ lý do, nhả chờ và đóng Escape",
    async ({ page }, info) => {
      await page.goto("/organizer");
      const href = await page
        .getByRole("link", { name: /Xác minh sinh viên/ })
        .first()
        .getAttribute("href");
      await page.route("**/api/v1/organizer/competitions/*/unverified-students*", (route) =>
        route.fulfill({ json: pagePayload([studentRow(1)], 1, 1, 20) }),
      );
      await page.goto(href!);
      await page.getByRole("button", { name: "Từ chối xác minh sinh viên Sinh viên 1" }).click();
      const dialog = page.getByRole("dialog");
      const reason = "MSSV không khớp danh sách đối chiếu.";
      await dialog.getByLabel(/Lý do/).fill(reason);
      await page.route("**/api/v1/auth/session", (route) => route.abort("internetdisconnected"));
      await dialog.getByRole("button", { name: "Từ chối xác minh" }).click();
      await expect(dialog.getByText("Không kết nối được tới máy chủ.")).toBeVisible();
      await expect(dialog.getByLabel(/Lý do/)).toHaveValue(reason);
      await expect(dialog.getByRole("button", { name: "Từ chối xác minh" })).toBeEnabled();
      await expectNoWcagViolations(page, info);
      await fs.mkdir(EVIDENCE_DIR, { recursive: true });
      if (info.project.name === "chromium-desktop") {
        await page.screenshot({
          path: path.join(EVIDENCE_DIR, "verification-network-error-dialog.png"),
          fullPage: true,
        });
      }
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      await page.unroute("**/api/v1/auth/session");
      await page.route("**/api/v1/auth/session", (route) =>
        route.fulfill({ json: { csrfToken: "e2e-csrf" } }),
      );
      await page.route("**/api/v1/organizer/competitions/*/students/*/verification", (route) =>
        route.abort("internetdisconnected"),
      );
      await page.getByRole("button", { name: "Từ chối xác minh sinh viên Sinh viên 1" }).click();
      const retryDialog = page.getByRole("dialog");
      await retryDialog.getByLabel(/Lý do/).fill(reason);
      await retryDialog.getByRole("button", { name: "Từ chối xác minh" }).click();
      await expect(
        retryDialog.getByText("Mất kết nối tới máy chủ khi xử lý yêu cầu."),
      ).toBeVisible();
      await expect(retryDialog.getByLabel(/Lý do/)).toHaveValue(reason);
      await expect(retryDialog.getByRole("button", { name: "Từ chối xác minh" })).toBeEnabled();
      await page.keyboard.press("Escape");
      await expect(retryDialog).toBeHidden();
    },
  );
});
