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
    // Tên nền tảng nằm ở khung đầu, thanh trên mang tên Tuổi trẻ Đại học Đà Nẵng.
    await expect(
      main
        .getByRole("region", { name: "Giới thiệu UD_NEXUS" })
        .getByText("UD_NEXUS", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("banner").getByRole("link", { name: "Tuổi trẻ Đại học Đà Nẵng", exact: true }),
    ).toBeVisible();
  });

  test("hai lối tắt dẫn đến đúng mục và có vùng bấm đủ lớn", async ({ page }) => {
    await page.goto("/");
    const main = page.getByRole("main");
    for (const [name, path] of [
      ["Khám phá cuộc thi", "/competitions"],
      ["Bắt đầu hành trình của bạn", "/login"],
    ] as const) {
      // Nút đăng nhập xuất hiện ở hero và cuối trang, cùng dẫn tới /login: kiểm nút ở hero.
      const link = main.getByRole("link", { name }).first();
      await expect(link).toHaveAttribute("href", path);
      await expect(link).toBeInViewport();
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("mỗi trường trong 9 trường thành viên có logo tải được", async ({ page }) => {
    await page.goto("/");
    const logos = page.locator('section[aria-labelledby="chin-truong"] li img');
    await expect(logos).toHaveCount(9);
    for (const logo of await logos.all()) {
      await logo.scrollIntoViewIfNeeded();
      await expect
        .poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
        .toBe(true);
    }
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

test("dải cuộc thi tạm dừng bằng bàn phím và các thẻ nhận focus nằm trong màn hình", async ({
  page,
}) => {
  const data = Array.from({ length: 5 }, (_, i) => ({
    id: String(i),
    slug: "test-" + i,
    title: "Cuộc thi số " + i,
    field: "Kỹ thuật",
    registrationDeadline: "2099-12-25T00:00:00Z",
    nextDropSessionAt: "2099-12-22T13:00:00Z",
    organizerUnit: {
      id: "unit",
      name: "Khoa Công nghệ",
      university: { id: "dut", code: "DUT", name: "ĐH Bách khoa" },
    },
  }));
  await page.route("**/api/v1/competitions?*", (route) => route.fulfill({ json: { data } }));
  await page.goto("/");
  const region = page.getByRole("region", { name: "Cuộc thi đang mở đăng ký" });
  const toggle = region.getByRole("button", { name: /^(Tạm dừng|Chạy tiếp) dải cuộc thi$/ });
  // Nút không hiện trên giao diện, chỉ hiện khi dùng phím Tab tới.
  await expect(toggle).toHaveCSS("opacity", "0");
  await toggle.press("Space");
  await expect(toggle).toHaveCSS("opacity", "1");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  for (const item of data) {
    await page.keyboard.press("Tab");
    const link = region.getByRole("link", { name: new RegExp(item.title) });
    await expect(link).toBeFocused();
    await expect(link).toBeInViewport({ ratio: 0.95 });
    await expect(link).toHaveAttribute("href", "/competitions/" + item.slug);
  }
});

test("giảm chuyển động giữ nền và khung chờ đứng yên", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/competitions?*", async (route) => {
    await pending;
    await route.fulfill({ json: { data: [] } });
  });
  try {
    await page.goto("/");
    const row = page.getByRole("region", { name: "Cuộc thi đang mở đăng ký" });
    await expect(row.locator('[aria-busy="true"]')).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Tạm dừng hình minh họa/ })).toHaveCount(0);
    await expect(row.locator("li").first()).toHaveCSS("animation-name", "none");
    await expect(page.locator("canvas")).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByText(/Chưa có cuộc thi nào đang mở đăng ký/)).toBeVisible();
});

test("mỗi khung trang chủ vừa một màn hình máy tính để chụp ảnh", async ({ page, isMobile }) => {
  const size = page.viewportSize()!;
  test.skip(isMobile, "chỉ chia khung trên máy tính dùng chuột");
  await page.goto("/");
  const frames = page.locator("[data-guest-frame]");
  await expect(frames).toHaveCount(6);
  const heights = await frames.evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().height),
  );
  for (const height of heights) expect(height).toBeLessThanOrEqual(size.height - 56);
});

test("lăn chuột một nấc rồi dừng thì sang đúng khung kế tiếp và quay lại được", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "chỉ lướt từng khung trên máy tính");
  await page.goto("/");
  const second = page.locator("[data-guest-frame]").nth(1);
  const top = () => second.evaluate((node) => Math.round(node.getBoundingClientRect().top));
  await page.mouse.move(640, 400);
  // Dải cuộc thi tải xong nghĩa là trang đã chạy mã phía trình duyệt.
  await expect(page.getByRole("main").locator("[aria-busy=true]")).toHaveCount(0);
  await page.mouse.wheel(0, 100);
  await expect.poll(async () => Math.abs((await top()) - 57)).toBeLessThanOrEqual(3);
  // Chờ trượt xong rồi mới lướt lên.
  await page.waitForTimeout(1000);
  await page.mouse.wheel(0, -100);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("cuộn dài không bị giữ lại ở từng khung", async ({ page, isMobile }) => {
  test.skip(isMobile, "chỉ có trên máy tính dùng chuột");
  await page.goto("/");
  await page.mouse.move(640, 400);
  // Dải cuộc thi tải xong nghĩa là trang đã chạy mã phía trình duyệt.
  await expect(page.getByRole("main").locator("[aria-busy=true]")).toHaveCount(0);
  for (let i = 0; i < 18; i++) await page.mouse.wheel(0, 100);
  // 1800px đi qua hơn hai khung và dừng giữa khung: đứng yên đúng chỗ người dùng dừng.
  await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(1800);
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => Math.round(scrollY))).toBe(1800);
});
