import { expect, test, type Page } from "@playwright/test";
import { expectNoWcagViolations } from "./axe";

const primary = (page: Page) => page.getByRole("navigation", { name: "Điều hướng chính" });
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}
test("khách không thấy chức năng riêng, bỏ qua điều hướng bằng bàn phím", async ({ page }) => {
  await page.goto("/");
  await expect(primary(page).getByRole("link")).toHaveCount(3);
  await expect(page.getByRole("link", { name: "Đăng nhập" })).toBeVisible();
  await expect(page.locator("summary")).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Bỏ qua điều hướng" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});
test("sinh viên đổi giữa ghép đội và bảng tin", async ({ page }, info) => {
  await page.goto("/design-system/shell");
  const nav = primary(page);
  const small = page.viewportSize()!.width < 768;
  await expect(nav.getByRole("link")).toHaveCount(small ? 5 : 7);
  await expect(page.getByRole("link", { name: "Thông báo" })).toBeVisible();
  await nav.getByRole("link", { name: small ? "Ghép đội" : "Phiên ghép đội" }).click();
  await expect(page.getByRole("heading", { name: "Phiên ghép đội" })).toBeVisible();
  await page.getByRole("link", { name: "Bảng tin" }).click();
  await expect(page.getByRole("heading", { name: "Bảng tin" })).toBeVisible();
  await expect(nav.locator("[aria-current]")).toHaveCount(1);
  if (small) {
    await expect(nav.locator("[aria-current]")).toHaveCSS("border-top-width", "3px");
    for (const link of await nav.getByRole("link").all()) {
      const box = await link.boundingBox();
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(box?.width).toBeGreaterThanOrEqual(44);
    }
  }
  await fits(page);
  await expectNoWcagViolations(page, info);
});
test("đổi không gian bằng bàn phím, đóng bằng Escape, thanh bên từ lg", async ({ page }, info) => {
  await page.goto("/design-system/shell");
  const toggle = page.locator("summary");
  await toggle.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("navigation", { name: "Không gian làm việc" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await menu.getByRole("link", { name: "Giám khảo" }).click();
  await expect(page.getByRole("heading", { name: "Bài được phân công" })).toBeVisible();
  const nav = primary(page);
  const box = await nav.boundingBox();
  const main = await page.getByRole("main").boundingBox();
  if (page.viewportSize()!.width >= 1024) expect(box!.x + box!.width).toBeLessThanOrEqual(main!.x);
  await fits(page);
  await expectNoWcagViolations(page, info);
});
test("biên breakpoint và nhãn dài không gây cuộn ngang", async ({ page }) => {
  await page.goto("/design-system/shell?path=/admin/units");
  for (const width of [320, 375, 767, 768, 1023, 1024, 1280]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(primary(page)).toHaveCSS("position", width < 768 ? "sticky" : "static");
    await fits(page);
  }
});

test("khách không thể chọn không gian riêng bằng đường dẫn", async ({ page }) => {
  for (const path of ["/admin", "/organizer", "/teams"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.locator("summary")).toHaveCount(0);
  }
});

test("mục chưa có màn hình báo chưa mở thay vì 404, đường dẫn lạ vẫn 404", async ({ page }) => {
  await page.goto("/");
  const nav = primary(page);
  for (const label of ["Cuộc thi", "Bảng tin", "Đăng nhập"]) {
    await nav.getByRole("link", { name: label }).click();
    await expect(page.getByRole("heading", { name: label })).toBeVisible();
    await expect(page.getByText("Chức năng này chưa mở.")).toBeVisible();
  }
  for (const path of ["/khong-co", "/competitions/123", "/me/appeals"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
  }
});

test("Back và bấm liên kết đều lấy lại quyền từ máy chủ cho khung", async ({ page }) => {
  await page.goto("/");
  await primary(page).getByRole("link", { name: "Cuộc thi" }).click();
  await expect(page.getByRole("heading", { name: "Cuộc thi" })).toBeVisible();
  // Back lấy trang từ bản lưu của router, không gọi máy chủ; chỉ lượt tải lại của khung mới gọi.
  const refreshed = page.waitForRequest(
    (request) => request.headers()["rsc"] === "1" && new URL(request.url()).pathname === "/",
  );
  await page.goBack();
  await refreshed;
  await expect(page.getByRole("heading", { name: "UD_NEXUS" })).toBeVisible();
});

test("320 px: menu không gian đẩy nội dung xuống, không che tab Phiên 20:00", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/design-system/shell?path=/drop");
  const tab = page.getByRole("navigation", { name: "Ghép đội" }).getByRole("link").first();
  await page.locator("summary").click();
  const menu = page.getByRole("navigation", { name: "Không gian làm việc" });
  await expect(menu).toBeVisible();
  const menuBox = (await menu.boundingBox())!;
  const tabBox = (await tab.boundingBox())!;
  expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(tabBox.y);
  await tab.click();
  await expect(page.getByRole("heading", { name: "Phiên ghép đội" })).toBeVisible();
  await fits(page);
});
