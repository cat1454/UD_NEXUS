// Trang kết quả Lớp 1 (SC-03) và Lớp 2 (SC-12), T-078. API-19, API-39..41 và API-04 được giả lập ở tầng
// mạng của trình duyệt vì backend (#73, #66) chưa có trên nhánh này: dữ liệu trong spec là dữ liệu giả.
import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

const SLUG = "hackathon-da-nang-xanh-2027";
const TEAM = "22222222-2222-4222-8222-222222222222";
const PUBLIC_URL = `/competitions/${SLUG}/results`;
const TEAM_URL = `/teams/${TEAM}/results`;
const PUBLIC_API = `**/api/v1/competitions/${SLUG}/results**`;
const TEAM_API = `**/api/v1/teams/${TEAM}/results`;
const CHOICE_API = `**/api/v1/teams/${TEAM}/results/res-3/post-choice`;
const CERT_API = `**/api/v1/teams/${TEAM}/results/res-1/certificate`;
const SESSION_API = "**/api/v1/auth/session";
const CSRF = "csrf-e2e-token";

const main = (page: Page) => page.getByRole("main");

async function expectFits(page: Page) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits, "trang không được cuộn ngang").toBe(true);
}

/** Thanh điều hướng đáy trên điện thoại che nội dung khi chưa cuộn; axe đo ở cuối trang. */
async function scrollToEnd(page: Page) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight - window.scrollY,
      ),
    )
    .toBeLessThanOrEqual(1);
}

const PUBLISHED = {
  competition: { slug: SLUG, title: "Hackathon Đà Nẵng Xanh 2027" },
  round: { id: "33333333-3333-4333-8333-333333333333", seq: 3, name: "Vòng Chung kết" },
  publishedAt: "2027-01-20T13:00:00.000Z",
  teams: [
    {
      teamName: "Đội Xanh Lá",
      schools: [
        { code: "DUE", name: "Trường ĐH Kinh tế" },
        { code: "DUT", name: "Trường ĐH Bách khoa" },
      ],
      outcome: "AWARDED",
      awardTitle: "Giải Nhất",
      publicSummary: "Ứng dụng cảnh báo giờ cao điểm.",
      productLinks: [
        { url: "https://example.com/xanh-la", host: "example.com" },
        { url: "https://github.com/xanh-la", host: "github.com" },
      ],
      // Trường backend không được phép trả nhưng UI phải tự bỏ nếu lỡ có (QT10).
      score: 9.75,
      rank: 1,
    },
    {
      teamName: "Đội Sóng",
      schools: [{ code: "VKU", name: "VKU" }],
      outcome: "ADVANCED",
      awardTitle: null,
      publicSummary: null,
      productLinks: [{ url: "javascript:alert(1)", host: "x" }],
      averageScore: 6.1,
    },
    { teamName: "Đội Mây", schools: [], outcome: "ELIMINATED", score: 2.5, rank: 24 },
  ],
};

test.describe("Lớp 1 công khai", () => {
  test("đã công bố: danh sách đạt giải và đi tiếp, không điểm, không thứ hạng, đạt axe, không cuộn ngang", async ({
    page,
  }, info) => {
    await page.route(PUBLIC_API, (route) => route.fulfill({ status: 200, json: PUBLISHED }));
    const response = await page.goto(PUBLIC_URL);
    expect(await response?.text()).not.toContain("Đội Xanh Lá");
    await expect(page).toHaveTitle("Kết quả cuộc thi · UD_NEXUS");
    await expect(main(page).getByRole("heading", { level: 1 })).toContainText(
      "Hackathon Đà Nẵng Xanh 2027",
    );
    await expect(main(page).getByRole("heading", { name: /Giải Nhất.*Đội Xanh Lá/ })).toBeVisible();
    await expect(main(page).getByRole("heading", { name: /Đi tiếp.*Đội Sóng/ })).toBeVisible();
    const text = (await main(page).innerText()).toLowerCase();
    for (const forbidden of ["đội mây", "9,75", "9.75", "6,1", "2,5", "hạng 24", "thứ hạng 1"]) {
      expect(text).not.toContain(forbidden);
    }
    const links = main(page).getByRole("link", { name: /Xem sản phẩm .* của Đội Xanh Lá/ });
    await expect(links).toHaveCount(2);
    await expect(links.first()).toHaveAttribute("href", "https://example.com/xanh-la");
    await expect(links.last()).toHaveAttribute("href", "https://github.com/xanh-la");
    await expect(main(page).getByText("DUE", { exact: true })).toBeVisible();
    await expect(main(page).getByText(/Trường ĐH Bách khoa/)).toBeVisible();
    await expect(
      main(page).getByRole("link", { name: /Xem sản phẩm .* của Đội Sóng/ }),
    ).toHaveCount(0);
    await expectFits(page);
    await scrollToEnd(page);
    await expectNoWcagViolations(page, info);
  });

  test("đang tải: khung chờ cho trình đọc màn hình", async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route(PUBLIC_API, async (route) => {
      await gate;
      await route.fulfill({ status: 200, json: PUBLISHED });
    });
    await page.goto(PUBLIC_URL);
    await expect(
      main(page).getByRole("status").filter({ hasText: "Đang tải kết quả" }),
    ).toBeAttached();
    release();
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("đã hẹn giờ: hiện thời điểm theo giờ Việt Nam, không có dữ liệu đội", async ({
    page,
  }, info) => {
    await page.route(PUBLIC_API, (route) =>
      route.fulfill({
        status: 404,
        json: {
          errorCode: "RESULTS_NOT_PUBLISHED",
          message: "Kết quả chưa được công bố.",
          hint: "Chờ BTC.",
          details: { publishAt: "2027-01-20T13:00:00.000Z" },
        },
      }),
    );
    await page.goto(PUBLIC_URL);
    await expect(
      main(page).getByText("Kết quả sẽ công bố lúc 20:00 20/01/2027 (GMT+7)"),
    ).toBeVisible();
    await expectFits(page);
    await expectNoWcagViolations(page, info);
  });

  test("chưa công bố và chưa hẹn giờ", async ({ page }) => {
    await page.route(PUBLIC_API, (route) =>
      route.fulfill({
        status: 404,
        json: { errorCode: "RESULTS_NOT_PUBLISHED", message: "m", hint: "h" },
      }),
    );
    await page.goto(PUBLIC_URL);
    await expect(main(page).getByText("Kết quả chưa được công bố")).toBeVisible();
  });

  test("cuộc thi không tồn tại: trang không tìm thấy chung", async ({ page }) => {
    await page.route(PUBLIC_API, (route) =>
      route.fulfill({ status: 404, json: { errorCode: "NOT_FOUND", message: "m", hint: "h" } }),
    );
    await page.goto(PUBLIC_URL);
    await expect(main(page).getByText("Không tìm thấy nội dung")).toBeVisible();
  });

  test("đã công bố nhưng chưa có đội: trạng thái trống", async ({ page }) => {
    await page.route(PUBLIC_API, (route) =>
      route.fulfill({ status: 200, json: { ...PUBLISHED, teams: [] } }),
    );
    await page.goto(PUBLIC_URL);
    await expect(main(page).getByText("Chưa có đội nào được công bố")).toBeVisible();
  });

  test("lỗi máy chủ: báo lỗi kèm mã và Thử lại", async ({ page }, info) => {
    let calls = 0;
    await page.route(PUBLIC_API, (route) => {
      calls += 1;
      return calls === 1
        ? route.fulfill({
            status: 500,
            json: { message: "Lỗi hệ thống.", hint: "Thử lại sau.", correlationId: "c-77" },
          })
        : route.fulfill({ status: 200, json: PUBLISHED });
    });
    await page.goto(PUBLIC_URL);
    const alert = main(page).getByRole("alert");
    await expect(alert).toContainText("Lỗi hệ thống.");
    await expect(alert).toContainText("c-77");
    await expectNoWcagViolations(page, info);
    await alert.getByRole("button", { name: "Thử lại" }).click();
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("slug sai định dạng hiện trang không tìm thấy, không gọi API-19", async ({ page }) => {
    // competitions/[slug]/loading.tsx (T-042) làm Next.js stream trang trước khi notFound(),
    // nên mã HTTP là 200. Kiểm tra giao diện không tìm thấy, noindex và không có lời gọi API.
    let apiCalls = 0;
    await page.route("**/api/v1/competitions/**/results**", (route) => {
      apiCalls += 1;
      return route.abort();
    });
    await page.goto("/competitions/Bad_Slug!/results");
    await expect(
      main(page).getByRole("heading", { level: 1, name: "Không tìm thấy nội dung" }),
    ).toBeVisible();
    await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
    expect(apiCalls).toBe(0);
  });
});

const TEAM_RESULTS = [
  {
    resultId: "res-1",
    roundId: "rd-1",
    roundName: "Vòng Chung kết",
    outcome: "AWARDED",
    awardTitle: "Giải Nhất",
    councilComment: "Giải pháp khả thi, trình bày rõ.",
    certificateAvailable: true,
    postChoice: null,
  },
  {
    resultId: "res-3",
    roundId: "rd-0",
    roundName: "Vòng Sơ loại",
    outcome: "ELIMINATED",
    councilComment: "Ý tưởng tốt, cần làm rõ mô hình doanh thu.",
    certificateAvailable: false,
    postChoice: null,
  },
];

async function mockTeam(page: Page, results: unknown = TEAM_RESULTS, myRole = "LEADER") {
  await page.route(`**/api/v1/teams/${TEAM}`, (route) =>
    route.fulfill({ status: 200, json: { teamId: TEAM, myRole } }),
  );
  await page.route(SESSION_API, (route) =>
    route.fulfill({ status: 200, json: { csrfToken: CSRF } }),
  );
  await page.route(TEAM_API, (route) => route.fulfill({ status: 200, json: results }));
}

test.describe("Lớp 2 của đội", () => {
  test("thành viên thường chỉ xem kết quả", async ({ page }) => {
    await mockTeam(page, TEAM_RESULTS, "MEMBER");
    await page.goto(TEAM_URL);
    await expect(
      page.getByText("Chỉ trưởng nhóm được chọn cách lưu hoặc công bố ý tưởng."),
    ).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(0);
  });
  test("trang không bị cache dùng chung và HTML không chứa dữ liệu của đội", async ({ page }) => {
    await mockTeam(page);
    const response = await page.goto(TEAM_URL);
    const cache = response?.headers()["cache-control"] ?? "";
    expect(cache).toContain("no-store");
    const html = (await response?.text()) ?? "";
    expect(html).not.toContain("Giải Nhất");
    expect(html).not.toContain("mô hình doanh thu");
    expect(html).toContain('content="noindex');
    await expect(page).toHaveTitle("Kết quả của đội · UD_NEXUS");
  });

  test("kết quả đạt giải và đội dừng bước: nhận xét, tải chứng nhận, hai lựa chọn; đạt axe, không cuộn ngang", async ({
    page,
  }, info) => {
    await mockTeam(page);
    await page.goto(TEAM_URL);
    await expect(
      main(page).getByRole("heading", { name: "Chúc mừng, đội đạt giải" }),
    ).toBeVisible();
    await expect(main(page).getByText("Giải Nhất", { exact: true })).toBeVisible();
    await expect(main(page).getByText("Giải pháp khả thi, trình bày rõ.")).toBeVisible();
    await expect(
      main(page).getByRole("heading", { name: "Đội không đạt ở vòng này" }),
    ).toBeVisible();
    await expect(
      main(page).getByRole("radio", { name: /Công bố ý tưởng lên Bảng tin/ }),
    ).not.toBeChecked();
    await expect(main(page).getByRole("radio", { name: /Lưu trữ nội bộ/ })).not.toBeChecked();
    await expectFits(page);
    await scrollToEnd(page);
    await expectNoWcagViolations(page, info);
  });

  test("tải Chứng nhận thành tích: nhận PNG và tải về", async ({ page }) => {
    await mockTeam(page);
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
      "base64",
    );
    await page.route(CERT_API, (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: png }),
    );
    await page.goto(TEAM_URL);
    const downloaded = page.waitForEvent("download");
    await main(page).getByRole("button", { name: "Tải Chứng nhận thành tích" }).click();
    expect((await downloaded).suggestedFilename()).toMatch(/^chung-nhan-.*\.png$/);
  });

  test("chứng nhận chưa kết xuất xong: báo thử lại sau", async ({ page }) => {
    await mockTeam(page);
    await page.route(CERT_API, (route) =>
      route.fulfill({ status: 404, json: { errorCode: "NOT_FOUND", message: "m", hint: "h" } }),
    );
    await page.goto(TEAM_URL);
    await main(page).getByRole("button", { name: "Tải Chứng nhận thành tích" }).click();
    await expect(
      main(page).getByText("Chứng nhận đang được tạo. Thử lại sau ít phút."),
    ).toBeVisible();
  });

  test("chọn công bố ý tưởng: dùng được bằng bàn phím, gửi CSRF, chống gửi lặp, rồi chỉ còn thông báo", async ({
    page,
  }) => {
    await mockTeam(page);
    let calls = 0;
    let headers: Record<string, string> = {};
    let body: unknown;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route(CHOICE_API, async (route) => {
      calls += 1;
      headers = route.request().headers();
      body = route.request().postDataJSON();
      await gate;
      await route.fulfill({ status: 200, json: {} });
    });
    await page.goto(TEAM_URL);
    const submit = main(page).getByRole("button", { name: "Lưu lựa chọn" });
    await submit.click();
    await expect(main(page).getByText("Chọn một trong hai cách xử lý ý tưởng.")).toBeVisible();
    expect(calls).toBe(0);
    const radio = main(page).getByRole("radio", { name: /Công bố ý tưởng lên Bảng tin/ });
    await radio.focus();
    await page.keyboard.press("Space");
    await expect(radio).toBeChecked();
    const input = main(page).getByLabel("Nội dung ý tưởng");
    await input.fill("a".repeat(301));
    await submit.click();
    await expect(main(page).getByRole("alert")).toContainText("300 ký tự");
    await input.fill("Vườn trường");
    const confirm = main(page).getByRole("checkbox", { name: /Tôi xác nhận đăng/ });
    await confirm.check();
    await input.fill("  Vườn trường thông minh  ");
    await expect(confirm).not.toBeChecked();
    await submit.click();
    expect(calls).toBe(0);
    await expect(
      main(page).locator("p").filter({ hasText: "Vườn trường thông minh" }),
    ).toBeVisible();
    await confirm.check();
    await expectFits(page);
    await submit.focus();
    await page.keyboard.press("Enter");
    await expect(submit).toHaveAttribute("aria-busy", "true");
    await submit.click({ force: true });
    release();
    await expect(main(page).getByText("Đội đã chọn công bố ý tưởng lên Bảng tin.")).toBeVisible();
    expect(calls).toBe(1);
    expect(headers["x-csrf-token"]).toBe(CSRF);
    expect(body).toEqual({ postChoice: "POST_TO_FEED", content: "Vườn trường thông minh" });
  });

  test("không phải Trưởng nhóm: hiện lý do của API, vẫn giữ lựa chọn", async ({ page }) => {
    await mockTeam(page);
    await page.route(CHOICE_API, (route) => {
      expect(route.request().postDataJSON()).toEqual({ postChoice: "ARCHIVE_PRIVATE" });
      return route.fulfill({
        status: 403,
        json: {
          errorCode: "NOT_TEAM_LEADER",
          message: "Chỉ Trưởng nhóm được thực hiện thao tác này.",
          hint: "Nhờ Trưởng nhóm thực hiện.",
        },
      });
    });
    await page.goto(TEAM_URL);
    await main(page)
      .getByRole("radio", { name: /Lưu trữ nội bộ/ })
      .check();
    await main(page).getByRole("button", { name: "Lưu lựa chọn" }).click();
    await expect(main(page).getByRole("alert")).toContainText("Chỉ Trưởng nhóm");
    await expect(main(page).getByRole("radio", { name: /Lưu trữ nội bộ/ })).toBeChecked();
  });

  test("đội đã chọn từ trước: chỉ hiện thông báo, không còn form", async ({ page }) => {
    await mockTeam(page, [{ ...TEAM_RESULTS[1], postChoice: "ARCHIVE_PRIVATE" }]);
    await page.goto(TEAM_URL);
    await expect(main(page).getByText("Đội đã chọn lưu trữ nội bộ trong hồ sơ.")).toBeVisible();
    await expect(main(page).getByRole("button", { name: "Lưu lựa chọn" })).toHaveCount(0);
  });

  test("chưa công bố: thông báo, không có dữ liệu", async ({ page }, info) => {
    await page.route(TEAM_API, (route) =>
      route.fulfill({
        status: 404,
        json: { errorCode: "RESULTS_NOT_PUBLISHED", message: "m", hint: "h" },
      }),
    );
    await page.goto(TEAM_URL);
    await expect(main(page).getByText("Kết quả chưa được công bố")).toBeVisible();
    await expectNoWcagViolations(page, info);
  });

  test("đội khác: trang không tìm thấy chung, không lộ đội có tồn tại hay không", async ({
    page,
  }, info) => {
    await page.route(TEAM_API, (route) =>
      route.fulfill({ status: 404, json: { errorCode: "NOT_FOUND", message: "m", hint: "h" } }),
    );
    await page.goto(TEAM_URL);
    await expect(main(page).getByText("Không tìm thấy nội dung")).toBeVisible();
    await expect(main(page)).not.toContainText("kết quả của đội");
    await expectNoWcagViolations(page, info);
  });

  test("chưa đăng nhập: yêu cầu đăng nhập", async ({ page }) => {
    await page.route(TEAM_API, (route) =>
      route.fulfill({
        status: 401,
        json: { errorCode: "UNAUTHENTICATED", message: "m", hint: "h" },
      }),
    );
    await page.goto(TEAM_URL);
    await expect(main(page).getByRole("alert")).toContainText("Bạn chưa đăng nhập.");
  });

  test("teamId sai định dạng là 404 ngay", async ({ page }) => {
    const response = await page.goto("/teams/khong-hop-le!/results");
    expect(response?.status()).toBe(404);
  });
});
