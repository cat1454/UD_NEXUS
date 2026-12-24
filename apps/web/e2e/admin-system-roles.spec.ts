// T-434: trang Quyền hệ thống. API được giả lập để không đổi vai trò tài khoản mẫu mà spec khác đang
// dùng; quy tắc phía máy chủ kiểm trong lib/admin/system-roles/system-roles.integration.test.ts.
import { expect, test } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

const TARGET = {
  id: "0193b000-0000-7000-8000-000000000002",
  fullName: "Lê Cán Bộ",
  email: "can-bo@example.org",
  systemRole: "STAFF",
  accountStatus: "ACTIVE",
  university: { code: "DUT", name: "Trường Đại học Bách khoa" },
};

test("cấp quyền Quản trị cần chọn vai trò, có lý do và báo kết quả", async ({ page }, info) => {
  await page.goto("/");
  const login = await page.request.post("/api/v1/auth/dev-login", {
    data: { account: "admin", returnTo: "/admin/roles" },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(login.ok()).toBe(true);

  let sent: unknown;
  await page.route("**/api/v1/admin/system-roles**", async (route) => {
    const request = route.request();
    if (request.method() === "PATCH") {
      sent = request.postDataJSON();
      await route.fulfill({ json: { ...TARGET, systemRole: "ADMIN" } });
      return;
    }
    const isStaff = new URL(request.url()).searchParams.get("systemRole") === "STAFF";
    await route.fulfill({
      json: {
        data: isStaff && sent === undefined ? [TARGET] : [],
        meta: { page: 1, size: 20, total: 0, totalPages: 0 },
      },
    });
  });

  await page.goto("/admin/roles");
  await expect(page.getByRole("heading", { name: "Quyền hệ thống", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Cán bộ, giảng viên" }).click();
  await page.getByRole("button", { name: `Đổi vai trò ${TARGET.fullName}` }).click();

  const dialog = page.getByRole("dialog");
  const submit = dialog.getByRole("button", { name: "Đổi vai trò" });
  await expect(submit).toBeDisabled();
  await dialog.getByRole("radio", { name: /Quản trị viên Đại học Đà Nẵng/ }).check();
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Lý do").fill("Bổ sung người trực hệ thống");
  await expectNoWcagViolations(page, info);
  await submit.click();

  await expect(
    page.getByText(`${TARGET.fullName} giờ là Quản trị viên Đại học Đà Nẵng.`),
  ).toBeVisible();
  expect(sent).toEqual({ systemRole: "ADMIN", reason: "Bổ sung người trực hệ thống" });
});
