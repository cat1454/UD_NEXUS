import { expect, test, type Page } from "@playwright/test";

const mascot = (page: Page) => page.getByRole("button", { name: "Mèo Nâu, đổi góc" });
async function release(page: Page, y: number) {
  const cat = mascot(page);
  const box = (await cat.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(170, y, { steps: 5 });
  await expect(cat).toHaveAttribute("data-phase", "drag");
  await page.mouse.up();
}

for (const mode of ["parachute", "rocket"] as const) {
  test(`Mèo bay bằng ${mode}, đậu trên nút và nhớ vị trí`, async ({ page }) => {
    await page.goto("/");
    const cat = mascot(page);
    const start = (await cat.boundingBox())!;
    await release(page, mode === "parachute" ? 140 : 600);
    await expect(cat).toHaveAttribute("data-phase", mode);
    await expect(cat).toHaveAttribute("data-phase", "idle");
    await expect(cat).toHaveAttribute("data-perched", /^(action|nav):/);
    const parked = (await cat.boundingBox())!;
    const key = await cat.getAttribute("data-perched");
    const target = page
      .locator(`a[data-perch="${key!.split(":")[0]}"][href="${key!.split(":")[1]}"]:visible`)
      .first();
    const button = (await target.boundingBox())!;
    expect(Math.abs(parked.y + parked.height - button.y)).toBeLessThanOrEqual(1);
    expect(parked.x + parked.width / 2).toBeGreaterThan(button.x);
    expect(parked.x + parked.width / 2).toBeLessThan(button.x + button.width);
    await target.click({ trial: true });
    await page.reload();
    await expect.poll(() => cat.boundingBox()).toEqual(parked);
    const right = parked.x < page.viewportSize()!.width / 2;
    await cat.press(right ? "ArrowRight" : "ArrowLeft");
    expect((await cat.boundingBox())?.x).toBeCloseTo(parked.x + (right ? 12 : -12), 0);
    await cat.press("Home");
    await expect.poll(() => cat.boundingBox()).toEqual(start);
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(cat).toBeInViewport({ ratio: 1 });
    const box = (await cat.boundingBox())!;
    const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
    expect(box.y + box.height).toBeLessThanOrEqual((await nav.boundingBox())!.y);
  });
}

test("bắt mèo đang bay, đổi hướng rồi hủy bằng Escape", async ({ page }) => {
  await page.goto("/");
  const cat = mascot(page);
  const start = await cat.boundingBox();
  await release(page, 140);
  await expect(cat).toHaveAttribute("data-phase", "parachute");
  await release(page, 600);
  await expect(cat).toHaveAttribute("data-phase", "rocket");
  await cat.press("Escape");
  await expect.poll(() => cat.boundingBox()).toEqual(start);
});

test("giảm chuyển động và không còn chỗ đậu", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page
    .locator("a[data-perch]")
    .evaluateAll((nodes) => nodes.forEach((n) => n.removeAttribute("data-perch")));
  const cat = mascot(page);
  await release(page, 600);
  await expect(cat).toHaveAttribute("data-phase", "idle");
  expect((await cat.boundingBox())!.y).toBe(80);
  await cat.press("Space");
  await expect(cat).toHaveAttribute("data-phase", "idle");
  expect((await cat.boundingBox())!.y).toBeGreaterThan(500);
});

test("chạm hoặc nhấn Enter để đổi góc mà không cần kéo", async ({ page, isMobile }) => {
  await page.goto("/");
  const cat = page.getByRole("button", { name: "Mèo Nâu, đổi góc" });
  await expect(cat).toBeVisible();
  if (isMobile) await cat.tap();
  else await cat.press("Enter");
  await expect.poll(async () => (await cat.boundingBox())?.x).toBeLessThan(20);
  await cat.press("Enter");
  await expect.poll(async () => (await cat.boundingBox())?.y).toBeLessThan(90);
});
