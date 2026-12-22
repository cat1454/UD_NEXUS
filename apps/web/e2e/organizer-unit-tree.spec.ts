import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createPrismaClient, type PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

// Cây đơn vị (T-433): CLB chọn Đoàn trường khi đăng ký, Chủ trì Đoàn trường duyệt, chạy thật trên PostgreSQL.
test.skip(process.env.E2E_TEST_DB !== "1", "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng");

// Khung đủ cao để cả trang nằm trên thanh điều hướng cố định: nút bị thanh này che một phần ở vị trí cuộn
// bất kỳ sẽ bị axe báo target-size dù cuộn tới là bấm được.
const VIEWPORTS = [
  { width: 375, height: 2000 },
  { width: 1280, height: 1600 },
] as const;

async function openAs(
  browser: Browser,
  db: PrismaClient,
  baseURL: string,
  user: { id: string; systemRole: string },
): Promise<{ context: BrowserContext; page: Page }> {
  const now = new Date();
  await db.consentRecord.create({
    data: {
      userId: user.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  const session = await createSession(db, {
    userId: user.id,
    systemRole: user.systemRole,
    now,
    userAgent: "Playwright T-433",
  });
  const context = await browser.newContext();
  await context.addCookies([{ name: SESSION_COOKIE, value: session.token, url: baseURL }]);
  return { context, page: await context.newPage() };
}

async function expectAccessible(page: Page, info: Parameters<typeof expectNoWcagViolations>[1]) {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expectNoWcagViolations(page, info);
  }
}

test("CLB chọn Đoàn trường khi đăng ký rồi Chủ trì Đoàn trường duyệt hồ sơ", async ({
  browser,
  baseURL,
}, info) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !baseURL) throw new Error("Cần DATABASE_URL và baseURL");
  const db = createPrismaClient(databaseUrl);
  const contexts: BrowserContext[] = [];
  try {
    const factories = createTestFactories(db);
    const university = await factories.university();
    const [representative, lead] = [await factories.user(), await factories.user()];
    const unionName = `Đoàn trường ${university.code}`;
    const clubName = `CLB Robotics ${university.code}`;
    const facultyName = `Khoa Điện ${university.code}`;
    const union = await factories.organizerUnit({
      universityId: university.id,
      name: unionName,
      unitType: "YOUTH_UNION",
      status: "APPROVED",
      contactUserId: lead.id,
    });
    const faculty = await factories.organizerUnit({
      universityId: university.id,
      name: facultyName,
      unitType: "FACULTY",
      status: "APPROVED",
    });
    await db.organizerMember.createMany({
      data: [
        { organizerUnitId: union.id, userId: lead.id, role: "LEAD" },
        { organizerUnitId: faculty.id, userId: lead.id, role: "COLLABORATOR" },
      ],
    });

    const club = await openAs(browser, db, baseURL, representative);
    contexts.push(club.context);
    await club.page.goto("/organizer/units/new");
    await club.page.getByLabel(/^Trường trực thuộc/).selectOption(university.id);
    await club.page.getByLabel(/^Đơn vị quản lý trực tiếp/).selectOption({ label: unionName });
    await club.page.getByLabel(/^Tên đơn vị/).fill(clubName);
    await club.page.getByLabel(/^Người phụ trách/).fill("Nguyễn Văn An");
    await club.page.getByLabel(/^Email liên hệ/).fill("clb@example.edu.vn");
    await club.page.getByLabel(/^Liên kết minh chứng/).fill("https://example.edu.vn/minh-chung");
    await expectAccessible(club.page, info);
    await club.page.getByRole("button", { name: "Gửi đăng ký đơn vị" }).click();
    await expect(club.page.getByText(`Đang chờ ${unionName} duyệt.`)).toBeVisible();

    const parent = await openAs(browser, db, baseURL, lead);
    contexts.push(parent.context);
    await parent.page.goto(`/organizer/units/${union.id}/child-units`);
    await expect(parent.page.getByText("Đoàn Thanh niên · Bạn là Chủ trì")).toBeVisible();
    await expect(parent.page.getByRole("heading", { name: clubName })).toBeVisible();
    await expectAccessible(parent.page, info);
    await parent.page.setViewportSize({ width: 1280, height: 720 });
    await parent.page.screenshot({ path: info.outputPath("hang-cho-duyet.png") });

    await parent.page.getByRole("button", { name: `Duyệt ${clubName}` }).click();
    const dialog = parent.page.getByRole("dialog");
    const confirm = dialog.getByRole("button", { name: "Duyệt đơn vị" });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole("textbox").fill("Minh chứng hợp lệ");
    await expectNoWcagViolations(parent.page, info);
    await confirm.click();
    await expect(parent.page.getByText(`Đã duyệt đơn vị ${clubName}.`)).toBeVisible();
    await expect(parent.page.getByText("Không có hồ sơ chờ duyệt")).toBeVisible();

    // Đổi sang đơn vị khác thì tên và vai trò đổi theo.
    await parent.page.getByLabel("Chuyển đơn vị").selectOption(faculty.id);
    await expect(parent.page).toHaveURL(new RegExp(`/organizer/units/${faculty.id}/members$`));
    await expect(parent.page.getByText("Khoa / Bộ môn · Bạn là Cộng tác viên")).toBeVisible();

    await club.page.reload();
    await expect(
      club.page.getByRole("main").getByRole("link", { name: "Tạo cuộc thi" }),
    ).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await db.$disconnect();
  }
});
