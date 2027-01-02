import { expect, test, type Page } from "@playwright/test";

const mascot = (page: Page) => page.getByRole("button", { name: "Mèo Nâu" });
async function release(page: Page, y: number) {
  const cat = mascot(page);
  const box = (await cat.boundingBox())!;
  // Nhắm giữa thân: mèo có thể đang rơi, nhắm sát đầu thì lúc nhấn chuột mèo đã đi qua.
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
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
    // Rocket bay lên nên điểm thả phải nằm dưới nút của khung đầu.
    await release(page, mode === "parachute" ? 140 : page.viewportSize()!.height - 20);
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
    // So với nút chứ không so tọa độ tuyệt đối: trình duyệt có thể khôi phục vị trí cuộn khác.
    await expect(cat).toHaveAttribute("data-perched", key!);
    await expect
      .poll(async () => {
        const [box, perch] = [(await cat.boundingBox())!, (await target.boundingBox())!];
        return Math.abs(box.y + box.height - perch.y);
      })
      .toBeLessThanOrEqual(1);
    expect((await cat.boundingBox())!.x).toBeCloseTo(parked.x, 0);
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

test("thanh trên của trang chủ giữ nguyên chiều cao và vị trí cuộn khi vừa rời đầu trang", async ({
  page,
}) => {
  await page.goto("/");
  const header = page.locator("header[data-scrolled]");
  const height = (await header.boundingBox())!.height;
  // 16 px nằm sát ngưỡng đổi trạng thái, nơi thanh trên từng co giãn qua lại liên tục.
  await page.evaluate(() => window.scrollTo(0, 16));
  await expect(header).toHaveAttribute("data-scrolled", "true");
  const samples = await page.evaluate(async () => {
    const seen: { scroll: number; height: number }[] = [];
    for (let frame = 0; frame < 40; frame += 1) {
      await new Promise(requestAnimationFrame);
      const bar = document.querySelector("header[data-scrolled]")!;
      seen.push({ scroll: window.scrollY, height: bar.getBoundingClientRect().height });
    }
    return seen;
  });
  for (const sample of samples) expect(sample).toEqual({ scroll: 16, height });
});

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

test("chạm hoặc nhấn Enter chỉ hiện lời chào rồi tự ẩn", async ({ page, isMobile }) => {
  await page.goto("/");
  const cat = mascot(page);
  const start = await cat.boundingBox();
  if (isMobile) await cat.tap();
  else await cat.press("Enter");
  const greeting = page.getByText("Bạn đang tìm đồng đội à?");
  await expect(greeting).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: /^(Đổi góc|Đóng)$/ })).toHaveCount(0);
  await expect(greeting).toBeHidden({ timeout: 3500 });
  expect(await cat.boundingBox()).toEqual(start);
});

test("mèo đậu vẫn chớp mắt, thở và vẫy đuôi mà không dịch chuyển", async ({ page }) => {
  await page.goto("/");
  const cat = mascot(page);
  await expect(cat).toHaveAttribute("data-phase", "idle");
  const box = await cat.boundingBox();
  const animationCount = () => cat.evaluate((el) => el.getAnimations({ subtree: true }).length);
  await expect.poll(animationCount).toBe(3);
  await cat.evaluate((el) => {
    for (const a of el.getAnimations({ subtree: true })) a.currentTime = 2024;
  });
  expect(await cat.boundingBox()).toEqual(box);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(animationCount).toBe(0);
  expect(await cat.boundingBox()).toEqual(box);
});

test("mười hoạt ảnh không lặp hai lượt gần nhất và dừng khi hiện lời chào", async ({ page }) => {
  const start = Date.parse("2026-12-15T08:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 60000);
  await page.goto("/");
  const cat = mascot(page);
  await expect(cat).toBeVisible();
  await page.clock.runFor(100);
  const names = ["read", "nap", "plane", "hat", "star", "wash", "idea", "wave", "music", "type"];
  const recent: string[] = [];
  for (const name of names) {
    const choices = names.filter((item) => !recent.includes(item));
    // Chọn đúng một khoảng xác suất trong danh sách còn lại.
    await page.evaluate(
      (value) => {
        Math.random = () => value;
      },
      (choices.indexOf(name) + 0.5) / choices.length,
    );
    await page.clock.fastForward(25000);
    await expect(cat).toHaveAttribute("data-activity", name);
    recent.unshift(name);
    recent.length = Math.min(recent.length, 2);
    if (name !== "type") {
      await page.clock.fastForward(4000);
      await expect(cat).not.toHaveAttribute("data-activity", /.+/);
    }
  }
  await cat.press("Enter");
  const greeting = page.getByText("Bạn đang tìm đồng đội à?");
  await expect(cat).not.toHaveAttribute("data-activity", /.+/);
  await page.clock.fastForward(2499);
  await expect(greeting).toBeVisible();
  await page.clock.fastForward(1);
  await expect(greeting).toBeHidden();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.fastForward(26000);
  await expect(cat).not.toHaveAttribute("data-activity", /.+/);
});

test("Mèo Nâu xuất hiện trên các trang khác ngoài trang chủ", async ({ page }) => {
  await page.goto("/competitions");
  const cat = mascot(page);
  await expect(cat).toBeVisible();
  // Khi góc nhà có nội dung, mèo nép một phần ra ngoài mép phải.
  await expect(cat).toBeInViewport({ ratio: 0.7 });
  const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
  if (await nav.isVisible()) {
    const box = (await cat.boundingBox())!;
    const navBox = (await nav.boundingBox())!;
    if (navBox.y > 200) {
      expect(box.y + box.height).toBeLessThanOrEqual(navBox.y);
    }
  }
});

test("Mèo Nâu dời chỗ khi góc nhà có nút, nút vẫn bấm được", async ({ page }) => {
  await page.goto("/competitions");
  const cat = mascot(page);
  await expect(cat).toBeVisible();
  // Chỉ còn mèo ở góc nhà, nên vị trí không phụ thuộc danh sách cuộc thi.
  await page.addStyleTag({ content: "main { display: none !important; }" });
  await page.evaluate(() => window.dispatchEvent(new Event("scroll")));
  await expect(cat).toBeInViewport({ ratio: 1 });
  const home = (await cat.boundingBox())!;

  await page.evaluate(({ x, y, width, height }) => {
    const button = document.createElement("button");
    button.textContent = "Lưu";
    button.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
    button.addEventListener("click", () => button.setAttribute("aria-pressed", "true"));
    document.body.append(button);
    window.dispatchEvent(new Event("scroll"));
  }, home);

  await expect
    .poll(async () => {
      const box = (await cat.boundingBox())!;
      return (
        box.x + box.width <= home.x ||
        box.x >= home.x + home.width ||
        box.y + box.height <= home.y ||
        box.y >= home.y + home.height
      );
    })
    .toBe(true);
  const button = page.getByRole("button", { name: "Lưu", exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
});
