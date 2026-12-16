import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

async function fitsViewport(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

test("khách truy cập SC-10 nhận 404 theo QT10 và đạt WCAG 2.2 AA", async ({ page }, info) => {
  const response = await page.goto(
    "/teams/01950000-0000-7000-8000-000000000101/submissions/01950000-0000-7000-8000-000000000201",
  );
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
  await fitsViewport(page);
  await expectNoWcagViolations(page, info);
});

test("đường dẫn teamId hoặc roundId không đúng UUID trả 404 sạch", async ({ page }) => {
  const response = await page.goto("/teams/khong-hop-le/submissions/vong-1");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
  await fitsViewport(page);
});
