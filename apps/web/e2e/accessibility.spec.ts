// Kiểm tra tiếp cận tự động bằng axe (T-043). axe chỉ phát hiện một phần tiêu chí WCAG 2.2 AA;
// bàn phím và trình đọc màn hình vẫn phải kiểm tay (T-128).
import { expect, test } from "@playwright/test";

import { analyzeWcag, expectNoWcagViolations } from "./axe";

test.describe("tiếp cận (axe, WCAG 2.0/2.1/2.2 A và AA)", () => {
  test("trang chủ không có vi phạm", async ({ page }, testInfo) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "UD_NEXUS" })).toBeVisible();

    await expectNoWcagViolations(page, testInfo);
  });

  // Ca đối chứng: HTML mẫu cố ý sai (không nằm trong ứng dụng) để chứng minh bước axe bắt được lỗi,
  // tránh trường hợp cấu hình sai khiến kiểm tra trên luôn xanh.
  test("đối chứng: axe phát hiện lỗi trên HTML mẫu cố ý sai", async ({ page }) => {
    await page.setContent(`
      <!doctype html>
      <html>
        <head><title>Đối chứng axe</title></head>
        <body>
          <main>
            <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40">
            <input type="text">
            <p style="color:#bbbbbb;background:#ffffff">Chữ tương phản thấp</p>
          </main>
        </body>
      </html>
    `);

    const results = await analyzeWcag(page);
    const ids = results.violations.map((violation) => violation.id);

    expect(ids).toEqual(
      expect.arrayContaining(["html-has-lang", "image-alt", "label", "color-contrast"]),
    );
  });
});
