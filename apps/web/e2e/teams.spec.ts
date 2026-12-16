import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

test("khách không truy cập được /teams, /teams/new hoặc /teams/[teamId] (chống dò tài nguyên QT10)", async ({
  page,
}, info) => {
  for (const path of [
    "/teams",
    "/teams/new",
    "/teams/0194b4d2-8a4f-7b20-9a10-123456789abc",
    "/teams/not-a-uuid",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Không tìm thấy nội dung" })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
  await expectNoWcagViolations(page, info);
});

test("khách mở đường dẫn mời /teams/join?token=... thấy hướng dẫn đăng nhập kèm returnTo và đạt WCAG 2.2 AA", async ({
  page,
}, info) => {
  await page.goto("/teams/join?token=sample-token-123456");
  await expect(
    page.getByRole("heading", { name: "Đăng nhập để nhận lời mời vào đội" }),
  ).toBeVisible();
  const loginLink = page.getByRole("link", { name: "Đăng nhập tài khoản sinh viên" });
  await expect(loginLink).toBeVisible();
  await expect(loginLink).toHaveAttribute(
    "href",
    "/login?returnTo=%2Fteams%2Fjoin%3Ftoken%3Dsample-token-123456",
  );

  const box = await loginLink.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);

  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page, info);
});

test("khách mở /teams/join không có token thấy hướng dẫn đăng nhập và không tràn ngang", async ({
  page,
}, info) => {
  await page.goto("/teams/join");
  await expect(page.getByRole("heading", { name: "Đăng nhập để gia nhập đội thi" })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page, info);
});
