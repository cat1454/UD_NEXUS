// Smoke test trang chủ (T-043): Web khởi động, trả trang đúng và dùng được ở 375 px, 1280 px.
import { expect, test } from "@playwright/test";

const INTRO = "Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Liên trường ĐHĐN";

test.describe("trang chủ", () => {
  test("trả 200, đúng tiêu đề, tiêu đề chính và nội dung giới thiệu", async ({ page }) => {
    const response = await page.goto("/");

    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle("UD_NEXUS");
    await expect(page.locator("html")).toHaveAttribute("lang", "vi");
    await expect(page.getByRole("heading", { level: 1, name: "UD_NEXUS" })).toBeVisible();

    const main = page.getByRole("main");
    await expect(main).toBeVisible();
    await expect(main).toContainText(INTRO);
  });

  test("không cuộn ngang ở khung đang kiểm", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "UD_NEXUS" })).toBeVisible();

    const { scrollWidth, clientWidth, innerWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      innerWidth: window.innerWidth,
    }));
    // Trang phải hiển thị đúng bề rộng khung (375 hoặc 1280 px), không bị co từ bố cục rộng hơn.
    expect(innerWidth).toBe(page.viewportSize()?.width);
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });
});
