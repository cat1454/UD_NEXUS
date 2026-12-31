import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

async function fitsViewport(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

const NOW_ISO = new Date("2026-12-16T10:00:00.000Z").toISOString();
const URGENT_DEADLINE = new Date("2026-12-17T18:00:00.000Z").toISOString(); // +32h (< 72h)
const NORMAL_DEADLINE = new Date("2026-12-26T10:00:00.000Z").toISOString(); // +10 ngày

const SAMPLE_ITEMS = [
  {
    id: "01940000-0000-7000-8000-000000000001",
    slug: "ud-hackathon-xanh-2026",
    title: "Hackathon Đà Nẵng Xanh 2026",
    template: "HACKATHON_48H",
    status: "PUBLISHED",
    field: "Công nghệ & Dữ liệu",
    registrationDeadline: URGENT_DEADLINE,
    interSchoolRequirement: {
      minTeamSize: 3,
      maxTeamSize: 5,
      minUniversities: 2,
    },
    nextDropSessionAt: "2026-12-17T13:00:00.000Z",
    organizerUnit: {
      id: "01940000-0000-7000-8000-000000000010",
      name: "Đoàn Thanh niên ĐH Bách khoa",
      unitType: "YOUTH_UNION",
      university: {
        id: "01940000-0000-7000-8000-000000000020",
        code: "DUT",
        name: "Trường Đại học Bách khoa - ĐHĐN",
      },
    },
  },
  {
    id: "01940000-0000-7000-8000-000000000002",
    slug: "khoi-nghiep-sv-udn-2026",
    title: "Khởi nghiệp Sinh viên ĐHĐN 2026",
    template: "STARTUP_3_ROUNDS",
    status: "JUDGING",
    field: "Khởi nghiệp",
    registrationDeadline: NORMAL_DEADLINE,
    interSchoolRequirement: {
      minTeamSize: 3,
      maxTeamSize: 5,
      minUniversities: 2,
    },
    nextDropSessionAt: null,
    organizerUnit: {
      id: "01940000-0000-7000-8000-000000000011",
      name: "CLB Khởi nghiệp DUE",
      unitType: "CLUB",
      university: {
        id: "01940000-0000-7000-8000-000000000021",
        code: "DUE",
        name: "Trường Đại học Kinh tế - ĐHĐN",
      },
    },
  },
];

/** Dưới 1024 px bộ lọc nằm sau nút "Bộ lọc". */
async function openFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Bộ lọc/ });
  if (await toggle.isVisible()) await toggle.click();
}

test("SC-01 hiển thị đủ 4 chỉ số, cảnh báo < 72h và đạt chuẩn WCAG 2.2 AA trên mobile & desktop", async ({
  page,
}, info) => {
  await page.route("**/api/v1/competitions*", async (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get("status");
    const keyword = url.searchParams.get("keyword")?.toLowerCase() ?? "";
    const filtered = SAMPLE_ITEMS.filter((item) => {
      if (status && item.status !== status) return false;
      if (keyword && !item.title.toLowerCase().includes(keyword)) return false;
      return true;
    });
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(NOW_ISO).toUTCString(),
      },
      body: JSON.stringify({
        data: filtered,
        meta: {
          page: Number(url.searchParams.get("page") ?? 1),
          size: Number(url.searchParams.get("size") ?? 20),
          total: filtered.length,
          totalPages: filtered.length === 0 ? 0 : 1,
        },
      }),
    });
  });

  await page.goto("/competitions");
  await expect(page.getByRole("heading", { name: "Cổng thông tin cuộc thi" })).toBeVisible();

  const cardLink = page.getByRole("link", { name: "Hackathon Đà Nẵng Xanh 2026" });
  await expect(cardLink).toBeVisible();
  await expect(cardLink).toHaveAttribute("href", "/competitions/ud-hackathon-xanh-2026");

  // Cảnh báo < 72 giờ có cả biểu tượng và chữ
  await expect(page.locator('article [data-tone="warning"]').getByText(/^Hạn: /)).toBeVisible();
  await expect(page.getByText("Bắt buộc ≥ 2 trường · Quy mô 3–5 thành viên").first()).toBeVisible();
  await expect(page.getByText(/Phiên ghép đội kế tiếp:.*GMT\+7/).first()).toBeVisible();

  // Không tràn ngang trên cả 375 px lẫn 1280 px
  await fitsViewport(page);
  await expectNoWcagViolations(page, info);

  // Kiểm tra không có chữ thừa ở phân trang và không còn nút "Áp dụng lĩnh vực"
  await expect(page.getByText("Đang ở trang đầu")).toHaveCount(0);
  await expect(page.getByText("Đang ở trang cuối")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Áp dụng lĩnh vực" })).toHaveCount(0);
});

test("SC-01 lọc, giữ bộ lọc khi F5, chuyển trang, trạng thái trống và lỗi thử lại", async ({
  page,
}) => {
  let shouldFail = false;

  await page.route("**/api/v1/competitions*", async (route) => {
    if (shouldFail) {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            message: "Dịch vụ tạm thời bận.",
            hint: "Vui lòng thử lại sau ít phút.",
            correlationId: "e2e-corr-503",
          },
        }),
      });
      return;
    }

    const url = new URL(route.request().url());
    const keyword = url.searchParams.get("keyword")?.toLowerCase() ?? "";
    const pageNum = Number(url.searchParams.get("page") ?? 1);
    const filtered = SAMPLE_ITEMS.filter(
      (item) => keyword === "" || item.title.toLowerCase().includes(keyword),
    );

    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(NOW_ISO).toUTCString(),
      },
      body: JSON.stringify({
        data: filtered,
        meta: {
          page: pageNum,
          size: 20,
          total: filtered.length === 0 ? 0 : 25,
          totalPages: filtered.length === 0 ? 0 : 2,
        },
      }),
    });
  });

  await page.goto("/competitions");
  await expect(page.getByRole("link", { name: "Hackathon Đà Nẵng Xanh 2026" })).toBeVisible();

  // Chuyển sang trang 2 và kiểm tra nút phân trang disable sạch sẽ
  await expect(page.getByRole("button", { name: "Trang trước" })).toBeDisabled();
  await page.getByRole("button", { name: "Trang sau" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByRole("button", { name: "Trang sau" })).toBeDisabled();

  // Tìm kiếm từ khóa không tồn tại -> Trạng thái trống + Xóa bộ lọc
  await page.getByLabel("Tìm kiếm cuộc thi").fill("Không tồn tại XYZ");
  await page.getByRole("button", { name: "Tìm kiếm" }).click();
  await expect(page).toHaveURL(/keyword=/);
  await expect(page.getByText("Không có cuộc thi khớp bộ lọc")).toBeVisible();

  // F5 vẫn giữ bộ lọc trên URL
  await page.reload();
  await expect(page.getByText("Không có cuộc thi khớp bộ lọc")).toBeVisible();

  // Bấm Xóa bộ lọc
  await page
    .getByRole("region", { name: "Danh sách cuộc thi" })
    .getByRole("button", { name: "Xóa bộ lọc" })
    .click();
  await expect(page).toHaveURL(/\/competitions$/);
  await expect(page.getByRole("link", { name: "Hackathon Đà Nẵng Xanh 2026" })).toBeVisible();

  // Kiểm tra trạng thái lỗi + nút Thử lại
  shouldFail = true;
  await openFilters(page);
  await page.getByRole("button", { name: "Đã công bố", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Danh sách cuộc thi" }).getByRole("alert"),
  ).toContainText("Dịch vụ tạm thời bận.");

  shouldFail = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("link", { name: "Hackathon Đà Nẵng Xanh 2026" })).toBeVisible();
});

test("SC-01 đếm ngược phút cuối từng giây tới hết hạn ở cả Thẻ và Bảng, không gọi thêm API", async ({
  page,
}) => {
  const baseMs = Date.parse(NOW_ISO);
  const pausedAtMs = baseMs + 60_000;
  const twoSecondsDeadline = new Date(pausedAtMs + 2_000).toISOString();
  let apiCalls = 0;

  await page.clock.install({ time: baseMs });
  await page.clock.pauseAt(pausedAtMs);

  await page.route("**/api/v1/competitions*", async (route) => {
    apiCalls += 1;
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(pausedAtMs).toUTCString(),
      },
      body: JSON.stringify({
        data: [
          {
            ...SAMPLE_ITEMS[0],
            registrationDeadline: twoSecondsDeadline,
          },
        ],
        meta: { page: 1, size: 20, total: 1, totalPages: 1 },
      }),
    });
  });

  // 1. Chế độ Thẻ (Card)
  await page.goto("/competitions");
  await page.clock.runFor(100);
  await page.clock.runFor(100);
  const cardTimer = page.locator("article [data-milestone]").first();
  await expect(cardTimer).toHaveAttribute("data-tone", "critical");
  await expect(cardTimer).toContainText("Còn 00:02");

  await page.clock.runFor(1_000);
  await expect(cardTimer).toContainText("Còn 00:01");

  await page.clock.runFor(1_000);
  await expect(cardTimer).toHaveAttribute("data-tone", "expired");
  await expect(cardTimer).toContainText("Đã hết hạn");
  expect(apiCalls).toBe(1);

  // 2. Chế độ Bảng (Table): căn về mốc giây tròn tiếp theo (pausedAtMs + 3_000)
  await page.clock.runFor(800);
  const tableNowMs = pausedAtMs + 3_000;
  const tableDeadline = new Date(tableNowMs + 2_000).toISOString();
  await page.unroute("**/api/v1/competitions*");
  apiCalls = 0;
  await page.route("**/api/v1/competitions*", async (route) => {
    apiCalls += 1;
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(tableNowMs).toUTCString(),
      },
      body: JSON.stringify({
        data: [
          {
            ...SAMPLE_ITEMS[0],
            registrationDeadline: tableDeadline,
          },
        ],
        meta: { page: 1, size: 20, total: 1, totalPages: 1 },
      }),
    });
  });

  await page.goto("/competitions?view=table");
  await page.clock.runFor(100);
  await page.clock.runFor(100);
  const tableTimer = page
    .getByRole("region", { name: "Danh sách cuộc thi" })
    .locator("[data-milestone]:visible")
    .first();
  await expect(tableTimer).toHaveAttribute("data-tone", "critical");
  await expect(tableTimer).toContainText("Còn 00:02");

  await page.clock.runFor(1_000);
  await expect(tableTimer).toContainText("Còn 00:01");

  await page.clock.runFor(1_000);
  await expect(tableTimer).toHaveAttribute("data-tone", "expired");
  await expect(tableTimer).toContainText("Đã hết hạn");
  expect(apiCalls).toBe(1);
});

test("SC-01 cập nhật cảnh báo đúng lúc khi đi qua ngưỡng 72 giờ ở cả Thẻ và Bảng", async ({
  page,
}) => {
  const baseMs = Date.parse(NOW_ISO);
  const pausedAtMs = baseMs + 60_000;
  const over72hDeadline = new Date(pausedAtMs + (72 * 3600 + 2) * 1000).toISOString();
  let apiCalls = 0;

  await page.clock.install({ time: baseMs });
  await page.clock.pauseAt(pausedAtMs);

  await page.route("**/api/v1/competitions*", async (route) => {
    apiCalls += 1;
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(pausedAtMs).toUTCString(),
      },
      body: JSON.stringify({
        data: [
          {
            ...SAMPLE_ITEMS[0],
            registrationDeadline: over72hDeadline,
          },
        ],
        meta: { page: 1, size: 20, total: 1, totalPages: 1 },
      }),
    });
  });

  // 1. Chế độ Thẻ: > 72h -> đúng 72h (0%, chưa cảnh báo) -> < 72h (bật cảnh báo), không gọi thêm API
  await page.goto("/competitions");
  await page.clock.runFor(100);
  await page.clock.runFor(100);
  const cardTimer = page.locator("article [data-milestone]").first();
  await expect(cardTimer).toHaveAttribute("data-tone", "normal");
  await expect(cardTimer.getByRole("progressbar")).toHaveCount(0);

  await page.clock.runFor(2_000);
  await expect(cardTimer).toHaveAttribute("data-tone", "normal");
  await expect(cardTimer.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await expect(cardTimer.getByRole("progressbar")).toHaveAttribute("data-warning", "false");

  await page.clock.runFor(1_000);
  await expect(cardTimer).toHaveAttribute("data-tone", "warning");
  await expect(cardTimer).toContainText("Hạn: ");
  await expect(cardTimer.getByRole("progressbar")).toHaveAttribute("data-warning", "true");
  expect(apiCalls).toBe(1);

  // 2. Chế độ Bảng: căn về mốc giây tròn tiếp theo (pausedAtMs + 4_000)
  await page.clock.runFor(800);
  const tableNowMs = pausedAtMs + 4_000;
  const table72hDeadline = new Date(tableNowMs + (72 * 3600 + 2) * 1000).toISOString();
  await page.unroute("**/api/v1/competitions*");
  apiCalls = 0;
  await page.route("**/api/v1/competitions*", async (route) => {
    apiCalls += 1;
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(tableNowMs).toUTCString(),
      },
      body: JSON.stringify({
        data: [
          {
            ...SAMPLE_ITEMS[0],
            registrationDeadline: table72hDeadline,
          },
        ],
        meta: { page: 1, size: 20, total: 1, totalPages: 1 },
      }),
    });
  });
  await page.goto("/competitions?view=table");
  await page.clock.runFor(100);
  await page.clock.runFor(100);
  const tableTimer = page
    .getByRole("region", { name: "Danh sách cuộc thi" })
    .locator("[data-milestone]:visible")
    .first();
  await expect(tableTimer).toHaveAttribute("data-tone", "normal");

  await page.clock.runFor(3_000);
  await expect(tableTimer).toHaveAttribute("data-tone", "warning");
  expect(apiCalls).toBe(1);
});

test("SC-01 hiển thị đủ 4 mốc thanh tiến trình 72h trên Thẻ, đạt WCAG 2.2 AA và vừa khung 375px & 1280px", async ({
  page,
}, info) => {
  const nowMs = Date.parse(NOW_ISO);
  const items = [
    {
      ...SAMPLE_ITEMS[0],
      id: "01940000-0000-7000-8000-000000000101",
      slug: "moc-tren-72h",
      title: "Cuộc thi Mốc trên 72h",
      registrationDeadline: new Date(nowMs + 80 * 3600 * 1000).toISOString(),
    },
    {
      ...SAMPLE_ITEMS[0],
      id: "01940000-0000-7000-8000-000000000102",
      slug: "moc-dung-72h",
      title: "Cuộc thi Mốc đúng 72h",
      registrationDeadline: new Date(nowMs + 72 * 3600 * 1000).toISOString(),
    },
    {
      ...SAMPLE_ITEMS[0],
      id: "01940000-0000-7000-8000-000000000103",
      slug: "moc-36h",
      title: "Cuộc thi Mốc 36h",
      registrationDeadline: new Date(nowMs + 36 * 3600 * 1000).toISOString(),
    },
    {
      ...SAMPLE_ITEMS[0],
      id: "01940000-0000-7000-8000-000000000104",
      slug: "moc-het-han",
      title: "Cuộc thi Mốc hết hạn",
      registrationDeadline: new Date(nowMs - 60 * 1000).toISOString(),
    },
  ];

  await page.route("**/api/v1/competitions*", async (route) => {
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(nowMs).toUTCString(),
      },
      body: JSON.stringify({
        data: items,
        meta: { page: 1, size: 20, total: items.length, totalPages: 1 },
      }),
    });
  });

  await page.goto("/competitions");

  const cardOver72 = page.locator("article", { hasText: "Cuộc thi Mốc trên 72h" });
  await expect(cardOver72.locator("[data-milestone]")).toHaveAttribute("data-tone", "normal");
  await expect(cardOver72.getByRole("progressbar")).toHaveCount(0);

  const cardExact72 = page.locator("article", { hasText: "Cuộc thi Mốc đúng 72h" });
  await expect(cardExact72.locator("[data-milestone]")).toHaveAttribute("data-tone", "normal");
  await expect(cardExact72.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await expect(cardExact72.getByRole("progressbar")).toHaveAttribute("data-warning", "false");

  const card36h = page.locator("article", { hasText: "Cuộc thi Mốc 36h" });
  await expect(card36h.locator("[data-milestone]")).toHaveAttribute("data-tone", "warning");
  await expect(card36h.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  await expect(card36h.getByRole("progressbar")).toHaveAttribute("data-warning", "true");
  await expect(card36h).toContainText("Hạn: ");

  const cardExpired = page.locator("article", { hasText: "Cuộc thi Mốc hết hạn" });
  await expect(cardExpired.locator("[data-milestone]")).toHaveAttribute("data-tone", "expired");
  await expect(cardExpired.getByRole("progressbar")).toHaveCount(0);
  await expect(cardExpired).toContainText("Đã hết hạn");
  await expect(cardExpired).not.toContainText("Đang mở đăng ký");

  await fitsViewport(page);
  await expectNoWcagViolations(page, info);
});

test("SC-01 chuyển Thẻ <-> Bảng sau khi thời gian trôi qua không gọi lại API và không tua ngược đồng hồ", async ({
  page,
}) => {
  const baseMs = Date.parse(NOW_ISO);
  const pausedAtMs = baseMs + 60_000;
  const deadline = new Date(pausedAtMs + 45_000).toISOString();
  let apiCalls = 0;

  await page.clock.install({ time: baseMs });
  await page.clock.pauseAt(pausedAtMs);

  await page.route("**/api/v1/competitions*", async (route) => {
    apiCalls += 1;
    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(pausedAtMs).toUTCString(),
      },
      body: JSON.stringify({
        data: [
          {
            ...SAMPLE_ITEMS[0],
            registrationDeadline: deadline,
          },
        ],
        meta: { page: 1, size: 20, total: 1, totalPages: 1 },
      }),
    });
  });

  await page.goto("/competitions");
  await page.clock.runFor(100);
  await page.clock.runFor(100);
  const cardTimer = page.locator("article [data-milestone]").first();
  await expect(cardTimer).toContainText("Còn 00:45");
  expect(apiCalls).toBe(1);

  // Để trang mở trôi qua 15 giây -> đồng hồ còn 00:30
  await page.clock.runFor(15_000);
  await expect(cardTimer).toContainText("Còn 00:30");

  // Chuyển sang Bảng: không gọi thêm API và đồng hồ giữ nguyên 00:30 (không tua ngược về 00:45)
  await page.getByRole("button", { name: "Bảng", exact: true }).click();
  await page.clock.runFor(100);
  const tableTimer = page
    .getByRole("region", { name: "Danh sách cuộc thi" })
    .locator("[data-milestone]:visible")
    .first();
  await expect(tableTimer).toContainText("Còn 00:30");
  await expect(tableTimer.locator('[aria-live="polite"]')).toBeAttached();
  expect(apiCalls).toBe(1);

  // Trôi thêm 10 giây nữa ở Bảng -> 00:20, chuyển lại Thẻ vẫn giữ 00:20
  await page.clock.runFor(10_000);
  await expect(tableTimer).toContainText("Còn 00:20");

  await page.getByRole("button", { name: "Thẻ", exact: true }).click();
  await page.clock.runFor(100);
  await expect(page.locator("article [data-milestone]").first()).toContainText("Còn 00:20");
  expect(apiCalls).toBe(1);
});

test("SC-01 hiển thị nhãn Đã công bố + Đã hết hạn cho cuộc thi PUBLISHED quá hạn và lọc giữ đúng phân trang", async ({
  page,
}) => {
  const expiredDeadline = new Date(Date.parse(NOW_ISO) - 3600_000).toISOString();

  await page.route("**/api/v1/competitions*", async (route) => {
    const url = new URL(route.request().url());
    const status = url.searchParams.get("status");
    const pageNum = Number(url.searchParams.get("page") ?? 1);
    const total = status === "PUBLISHED" ? 15 : 25;

    await route.fulfill({
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date(NOW_ISO).toUTCString(),
      },
      body: JSON.stringify({
        data: [
          {
            ...SAMPLE_ITEMS[0],
            status: "PUBLISHED",
            registrationDeadline: expiredDeadline,
          },
        ],
        meta: {
          page: pageNum,
          size: 20,
          total,
          totalPages: status === "PUBLISHED" ? 1 : 2,
        },
      }),
    });
  });

  await page.goto("/competitions");
  // Lượt đầu máy chủ đọc CSDL thật; đợi danh sách giả lập thay vào rồi mới kiểm.
  await expect(page.locator("article")).toHaveCount(1);
  await expect(page.getByText("Đang mở đăng ký")).toHaveCount(0);
  await expect(page.locator("article").getByText("Đã công bố", { exact: true })).toBeVisible();
  await expect(page.locator("article").getByText("Đã hết hạn", { exact: true })).toBeVisible();

  // Lọc theo PUBLISHED giữ nguyên total & phân trang từ API-16
  await openFilters(page);
  await page
    .getByRole("group", { name: "Lọc theo trạng thái cuộc thi" })
    .getByRole("button", { name: "Đã công bố", exact: true })
    .click();
  await expect(page).toHaveURL(/status=PUBLISHED/);
  await expect(page.getByRole("heading", { level: 2, name: "15 cuộc thi" })).toBeVisible();
  await expect(page.getByText("Tổng 15 cuộc thi")).toBeVisible();

  // Chuyển sang chế độ Bảng kiểm tra nhất quán
  await page.getByRole("button", { name: "Bảng", exact: true }).click();
  await expect(page.getByText("Đang mở đăng ký")).toHaveCount(0);
  const visibleTable = page
    .getByRole("region", { name: "Danh sách cuộc thi" })
    .locator("table:visible, dl:visible")
    .first();
  await expect(visibleTable.getByText("Đã công bố", { exact: true })).toBeVisible();
  await expect(visibleTable.getByText("Đã hết hạn", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "15 cuộc thi" })).toBeVisible();
});

test("SC-01 chưa có cuộc thi nào: không báo nhầm là lọc rỗng, bộ lọc chỉ render một lần", async ({
  page,
}) => {
  await page.route("**/api/v1/competitions*", async (route) => {
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "application/json", Date: new Date(NOW_ISO).toUTCString() },
      body: JSON.stringify({ data: [], meta: { page: 1, size: 20, total: 0, totalPages: 0 } }),
    });
  });

  await page.goto("/competitions");
  await expect(page.getByText("Chưa có cuộc thi nào được công bố")).toBeVisible();
  await expect(page.getByText("Không có cuộc thi khớp bộ lọc")).toHaveCount(0);
  // Mỗi trường của bộ lọc chỉ có một phần tử trong DOM, ở mọi khổ màn hình.
  await expect(page.getByLabel("Đơn vị tổ chức")).toHaveCount(1);
  expect(
    await page.evaluate(() => {
      const ids = [...document.querySelectorAll("[id]")].map((node) => node.id);
      return ids.length - new Set(ids).size;
    }),
  ).toBe(0);
});

test("SC-01 cuộn xuống: ô tìm kiếm dính trên máy tính, tìm từ giữa danh sách thì về đầu kết quả", async ({
  page,
}, info) => {
  const items = Array.from({ length: 20 }, (_, index) => ({
    ...SAMPLE_ITEMS[0],
    id: `01940000-0000-7000-8000-0000000001${String(index).padStart(2, "0")}`,
    slug: `cuoc-thi-${index}`,
    title: `Cuộc thi số ${index}`,
  }));
  await page.route("**/api/v1/competitions*", (route) =>
    route.fulfill({
      headers: { Date: new Date(NOW_ISO).toUTCString() },
      json: { data: items, meta: { page: 1, size: 20, total: 20, totalPages: 1 } },
    }),
  );
  await page.goto("/competitions?keyword=thi");
  const count = page.getByRole("heading", { level: 2, name: "20 cuộc thi" });
  await expect(count).toBeVisible();
  const search = page.getByLabel("Tìm kiếm cuộc thi");
  await page.evaluate(() => window.scrollTo(0, 1200));
  await expect(page.getByRole("heading", { level: 1 })).not.toBeInViewport();
  if ((page.viewportSize()?.width ?? 0) < 1024) {
    await expect(search).not.toBeInViewport();
    return;
  }

  await expect(search).toBeInViewport({ ratio: 1 });
  const bar = (await page.locator("[data-search-bar]").boundingBox())!;
  const filters = (await page.getByLabel("Thanh lọc cuộc thi").boundingBox())!;
  expect(filters.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  await expectNoWcagViolations(page, info);

  await search.fill("số");
  await search.press("Enter");
  await expect(page).toHaveURL(/keyword=s/);
  await expect(count).toBeInViewport({ ratio: 1 });
  await expect(search).toBeFocused();
  expect((await count.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
});
