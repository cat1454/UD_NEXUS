// Smoke test trang chủ (T-043): Web khởi động, trả trang đúng và dùng được ở 375 px, 1280 px.
import { expect, test } from "@playwright/test";

const INTRO = "Hệ sinh thái Đổi mới Sáng tạo & Nghiên cứu Đại học Đà Nẵng";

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
      const link = main.getByRole("link", { name });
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
  const frames = page.locator("[data-guest-frame]:visible");
  const expectFramesFit = async () => {
    const heights = await frames.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().height),
    );
    for (const height of heights) expect(height).toBeLessThanOrEqual(size.height - 56);
  };
  // Tự giả dữ liệu: số cuộc thi đã công bố trong CSDL thử không quyết định được bài này đạt hay hỏng.
  const mockLanding = async (results: unknown[], students: number) => {
    await page.unrouteAll();
    await page.route("**/api/v1/public/results/recent*", (route) =>
      route.fulfill({ json: { data: results } }),
    );
    await page.route("**/api/v1/public/stats", (route) =>
      route.fulfill({
        json: { data: { openCompetitions: 6, teams: 128, students, universities: 9 } },
      }),
    );
  };

  await mockLanding([], 0);
  await page.goto("/");
  await expect(frames).toHaveCount(6);
  await expectFramesFit();

  const awards = ["GOLD", "SILVER", "BRONZE", null, null].map((medal, index) => ({
    awardTitle: `Giải số ${index + 1}`,
    medal,
    teamName: `Đội thử ${index + 1}`,
    logoUrl: null,
    universities: ["DUT", "DUE"],
  }));
  await mockLanding(
    [1, 2, 3, 4].map((n) => ({
      competition: { slug: `da-cong-bo-${n}`, title: `Cuộc thi đã công bố ${n}` },
      publishedAt: "2026-12-12T13:00:00Z",
      winners: awards,
    })),
    540,
  );
  await page.reload();
  await expect(frames).toHaveCount(7);
  const results = page.getByRole("region", { name: "Kết quả vừa công bố" });
  await expect(results.getByRole("heading", { level: 3 })).toHaveCount(2);
  await expect(results.getByText("và 2 giải khác")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "Số liệu hôm nay" })).toBeVisible();
  await expectFramesFit();
});

test("màn hình rộng: nền khung tràn hai bên mà không cuộn ngang, nội dung thẳng hàng với thanh trên", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "chỉ áp dụng trên máy tính");
  await page.setViewportSize({ width: 1920, height: 950 });
  await page.goto("/");
  const frames = page.locator("[data-guest-frame]");
  await expect(frames.first()).toHaveAttribute("data-tone", "hero");
  await expect(frames.first()).toHaveCSS("border-image-outset", /^32px 1920px 0/);
  const logo = await page.getByRole("banner").getByRole("link").first().boundingBox();
  const frame = await frames.first().boundingBox();
  expect(frame!.width).toBe(1360);
  expect(frame!.x).toBeCloseTo(logo!.x, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1920);
});

test("cuộn tự do: lăn tới đâu dừng tại đó, trang không tự trượt", async ({ page, isMobile }) => {
  test.skip(isMobile, "chỉ lăn chuột trên máy tính");
  await page.goto("/");
  await page.mouse.move(640, 400);
  // Dải cuộc thi tải xong nghĩa là trang đã chạy mã phía trình duyệt.
  await expect(page.getByRole("main").locator("[aria-busy=true]")).toHaveCount(0);
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  let expected = 0;
  // Một nấc chuột rồi một lượt cuộn dài.
  for (const notches of [1, 17]) {
    for (let i = 0; i < notches; i++) await page.mouse.wheel(0, 100);
    expected += notches * 100;
    await expect.poll(scrollY).toBe(expected);
    await page.waitForTimeout(900);
    expect(await scrollY()).toBe(expected);
  }
});

test("chính sách dữ liệu: cuộn xuống vẫn thấy trọn mục lục dưới thanh trên", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1024, "mục lục chỉ đứng yên trên máy tính");
  await page.goto("/privacy");
  await page.evaluate(() => window.scrollTo(0, 500));
  const title = page.getByText("Trên trang này", { exact: true }).locator("visible=true");
  const banner = (await page.getByRole("banner").boundingBox())!;
  await expect(title).toBeInViewport();
  expect((await title.boundingBox())!.y).toBeGreaterThanOrEqual(banner.y + banner.height);
});
