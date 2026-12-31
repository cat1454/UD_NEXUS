import { expect, test } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

// T-429: trang giới thiệu gói doanh nghiệp, mở được khi chưa đăng nhập.
test("khách mở từ chân trang, thấy bảng so sánh, cam kết và cách liên hệ", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Dành cho doanh nghiệp" }).click();
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toHaveText("Gói dành cho doanh nghiệp");
  await expect(main).toContainText("gói dự kiến, chưa mở bán");
  await expect(main).toContainText("Mức giá chưa được chốt");

  const table = main.getByRole("table");
  await expect(table.getByRole("columnheader")).toHaveText([
    "Quyền lợi",
    "Miễn phí",
    "Theo dõi",
    "Đối tác",
  ]);
  const cells = (name: string) => table.getByRole("row", { name }).getByRole("cell");
  await expect(cells("Xem cuộc thi và kết quả công khai")).toContainText(["Có", "Có", "Có"]);
  await expect(cells("Xem danh mục dự án")).toContainText(["Không", "Có", "Có"]);
  await expect(cells("Gửi yêu cầu gặp đội")).toContainText(["Không", "Không", "Có"]);
  for (const commitment of [
    "Sinh viên dùng miễn phí",
    "Đội tự chọn chia sẻ",
    "Không bán điểm và dữ liệu cá nhân",
    "Không giữ tiền đầu tư",
  ]) {
    await expect(main.getByText(commitment)).toBeVisible();
  }

  // Chỉ mở ứng dụng thư hoặc sao chép địa chỉ: trang không có biểu mẫu, ô nhập hay nút thanh toán.
  await expect(main.getByRole("link", { name: "Gửi email liên hệ" })).toHaveAttribute(
    "href",
    /^mailto:vanphong\.dhdn@ac\.udn\.vn\?subject=/,
  );
  await expect(main.locator("form, input")).toHaveCount(0);
  await expect(main.getByRole("button")).toHaveText(["Sao chép địa chỉ"]);

  const viewport = page.viewportSize()!;
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
  }));
  expect(size.width).toBeLessThanOrEqual(viewport.width);
  // Nới khung cao bằng cả trang để thanh điều hướng không che dở liên kết khi axe đo vùng chạm.
  await page.setViewportSize({ width: viewport.width, height: size.height });
  await expectNoWcagViolations(page, testInfo);
});
