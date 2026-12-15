import { expect, test } from "@playwright/test";

test("tiêu đề đổi đủ năm cụm, lặp lại và giữ nguyên bố cục", async ({ page }) => {
  await page.goto("/");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveAccessibleName("UD_NEXUS – Tìm đồng đội cho ý tưởng của bạn");
  const pause = page.getByRole("button", { name: "Tạm dừng đổi chữ" });
  await expect(pause.locator("svg")).toHaveCount(0);
  await pause.press("Enter");
  const words = heading.locator("[data-paused] > span");
  await expect(words).toHaveCount(5);
  await expect(words.first()).toHaveCSS("animation-play-state", "paused");
  await heading.evaluate((el) => {
    for (const animation of el.getAnimations({ subtree: true })) animation.currentTime = 2400;
  });
  await expect(words.first()).toHaveCSS("opacity", "1");
  await expect(words.nth(1)).toHaveCSS("opacity", "0");
  const actions = page.getByRole("link", { name: "Khám phá cuộc thi" });
  const bounds = await actions.boundingBox();
  const order = ["đồng đội", "cuộc thi", "cố vấn", "góp ý", "góc nhìn mới", "đồng đội"];
  for (const [step, word] of order.entries()) {
    await heading.evaluate(
      (el, time) => {
        for (const animation of el.getAnimations({ subtree: true })) animation.currentTime = time;
      },
      step * 2500 + 500,
    );
    await expect(heading.getByText(word, { exact: true })).toHaveCSS("opacity", "1");
    expect(await actions.boundingBox()).toEqual(bounds);
  }
  await page.getByRole("button", { name: "Tiếp tục đổi chữ" }).click();
  await expect(words.first()).toHaveCSS("animation-play-state", "running");
});

test("chế độ giảm chuyển động giữ đồng đội và ẩn nút tạm dừng", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading.getByText("đồng đội", { exact: true })).toHaveCSS("opacity", "1");
  await expect(heading.getByText("góc nhìn mới", { exact: true })).toHaveCSS("opacity", "0");
  await expect(page.getByRole("button", { name: "Tạm dừng đổi chữ" })).toHaveCount(0);
  expect(await heading.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
});
