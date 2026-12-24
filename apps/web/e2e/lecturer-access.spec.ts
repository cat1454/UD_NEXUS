// Lối vào giảng viên SC-05, SC-50, SC-51 và phần duyệt ở SC-44 (ADR-57). Gửi thư và xác nhận mã được giả lập
// vì E2E không có hộp thư; quy tắc cấp vai trò kiểm ở lib/me/school-email.integration.test.ts và
// lib/admin/staff-role-requests/staff-role-requests.integration.test.ts.
import { randomUUID } from "node:crypto";

import { expect, test, type Page } from "@playwright/test";
import { createPrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { createSession, SESSION_COOKIE } from "../lib/auth/session";
import { expectNoWcagViolations } from "./axe";

const main = (page: Page) => page.getByRole("main");

async function expectNoOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "trang không cuộn ngang").toBeLessThanOrEqual(0);
}

test("khách mở trang liên kết email được đưa về lối đăng nhập Giảng viên", async ({
  page,
}, info) => {
  await page.goto("/lecturer/link");
  await expect(page).toHaveURL(/\/login\?returnTo=%2Flecturer%2Flink$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Đăng nhập dành cho giảng viên" }),
  ).toBeVisible();
  await expectNoOverflow(page);
  await expectNoWcagViolations(page, info);

  await main(page).getByRole("link", { name: "Sinh viên", exact: true }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Đăng nhập vào UD_NEXUS" }),
  ).toBeVisible();
});

test("liên kết email cán bộ rồi vào thẳng khu Giảng viên", async ({
  page,
  context,
  baseURL,
}, info) => {
  test.skip(
    process.env.E2E_TEST_DB !== "1",
    "Cần E2E_TEST_DB=1 và CSDL PostgreSQL thử nghiệm riêng",
  );
  const db = createPrismaClient(process.env.DATABASE_URL!);
  try {
    const f = createTestFactories(db, { namespace: `g${randomUUID().slice(0, 8)}` });
    const user = await f.user({ verificationStatus: "UNVERIFIED" });
    const { token } = await createSession(db, {
      userId: user.id,
      systemRole: user.systemRole,
      userAgent: "Playwright ADR-57",
      now: new Date(),
    });
    await context.addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL! }]);

    let requested: unknown;
    await page.route("**/api/v1/me/school-email/request-otp", async (route) => {
      requested = route.request().postDataJSON();
      await route.fulfill({ json: { expiresInSeconds: 600, resendAfterSeconds: 60 } });
    });
    await page.route("**/api/v1/me/school-email/verify-otp", async (route) => {
      await db.user.update({ where: { id: user.id }, data: { systemRole: "STAFF" } });
      await route.fulfill({
        json: {
          universityId: randomUUID(),
          schoolEmail: "gv.minh@dut.udn.vn",
          verificationStatus: "DOMAIN_VERIFIED",
          verifiedAt: new Date().toISOString(),
          systemRole: "STAFF",
        },
      });
    });

    await page.goto("/lecturer");
    await expect(page).toHaveURL(/\/lecturer\/link$/);
    await expectNoWcagViolations(page, info);
    await main(page).getByRole("textbox", { name: "Email cán bộ của trường" }).fill("gv.minh");
    await main(page).getByRole("button", { name: "Gửi mã OTP" }).click();
    await expect(main(page).getByText("Nhập email cán bộ do trường cấp")).toBeVisible();
    await main(page)
      .getByRole("textbox", { name: "Email cán bộ của trường" })
      .fill("gv.minh@dut.udn.vn");
    await main(page).getByRole("button", { name: "Gửi mã OTP" }).click();
    await main(page).getByRole("textbox", { name: "Mã OTP 6 số" }).fill("123456");
    expect(requested).toEqual({ schoolEmail: "gv.minh@dut.udn.vn", forStaffRole: true });
    await expectNoOverflow(page);
    await expectNoWcagViolations(page, info);
    await main(page).getByRole("button", { name: "Xác nhận mã" }).click();

    await expect(page).toHaveURL(/\/lecturer$/);
    await expect(page.getByRole("heading", { level: 1, name: "Khu Giảng viên" })).toBeVisible();
    await expect(main(page).getByText("Không có đề tài chờ xác nhận")).toBeVisible();
    await expect(
      page.locator(`a[href="/lecturer/topics"]`).filter({ visible: true }).first(),
    ).toBeVisible();
    await expectNoOverflow(page);
    await expectNoWcagViolations(page, info);
  } finally {
    await db.$disconnect();
  }
});

test("Quản trị viên duyệt yêu cầu làm giảng viên, bắt buộc có lý do", async ({ page }, info) => {
  await page.goto("/");
  const login = await page.request.post("/api/v1/auth/dev-login", {
    data: { account: "admin", returnTo: "/admin/roles" },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(login.ok()).toBe(true);
  const item = {
    id: "0193b000-0000-7000-8000-0000000000a1",
    status: "PENDING",
    createdAt: "2026-12-24T01:00:00.000Z",
    decidedAt: null,
    decisionReason: null,
    user: {
      id: "0193b000-0000-7000-8000-0000000000a2",
      fullName: "Ngô Giảng Viên",
      email: "gv@example.org",
      schoolEmail: "gv@vku.udn.vn",
      university: { code: "VKU", name: "Trường Đại học Việt - Hàn" },
    },
  };
  let sent: unknown;
  await page.route("**/api/v1/admin/staff-role-requests**", async (route) => {
    const request = route.request();
    if (request.method() === "PATCH") {
      sent = request.postDataJSON();
      await route.fulfill({ json: { ...item, status: "APPROVED" } });
      return;
    }
    const data = sent === undefined ? [item] : [];
    await route.fulfill({
      json: { data, meta: { page: 1, size: 20, total: data.length, totalPages: data.length } },
    });
  });

  await page.goto("/admin/roles");
  await page.getByRole("button", { name: "Duyệt Ngô Giảng Viên" }).click();
  const dialog = page.getByRole("dialog");
  const submit = dialog.getByRole("button", { name: "Duyệt làm giảng viên" });
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Lý do").fill("Có trong danh sách khoa");
  await expectNoWcagViolations(page, info);
  await submit.click();
  await expect(page.getByText("Ngô Giảng Viên giờ là Cán bộ, giảng viên.")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Yêu cầu làm giảng viên/ })).toHaveCount(0);
  expect(sent).toEqual({ decision: "APPROVE", reason: "Có trong danh sách khoa" });
});
