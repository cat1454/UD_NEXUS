// Công bố kết quả hai lớp (SC-29, T-184). API-101..104 và API-04 được giả lập ở tầng mạng của trình
// duyệt. Hình dạng API-101..103 bám schema thật của T-064 (`lib/judging/results-endpoints.ts`);
// API-104 bám T-065 (#304, chưa merge).
// Desktop-first: chạy ở khung 1280 px (design-system.md §1).
import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

test.beforeEach(({ browserName }, info) => {
  void browserName;
  test.skip(
    info.project.name !== "chromium-desktop",
    "SC-29 là màn hình desktop-first, kiểm ở 1280 px",
  );
});
// Giờ máy cố ý lệch múi giờ Việt Nam để chứng minh giờ hẹn không phụ thuộc máy.
test.use({ timezoneId: "America/New_York" });

const ROUND = "11111111-1111-4111-8111-111111111111";
const PAGE_URL = `/organizer/competitions/c-1/results?roundId=${ROUND}`;
const RANKINGS_URL = `**/api/v1/organizer/rounds/${ROUND}/rankings`;
const RESULTS_URL = `**/api/v1/organizer/rounds/${ROUND}/results`;
const PREVIEW_URL = `**/api/v1/organizer/rounds/${ROUND}/results/preview`;
const PUBLISH_URL = `**/api/v1/organizer/rounds/${ROUND}/results/publish`;
const SESSION_URL = "**/api/v1/auth/session";
const CSRF = "csrf-e2e-token";

const TEAMS = [
  { teamId: "t-1", teamName: "Đội Xanh Lá", rank: 1, averageScore: 8.75, tieNeedsDecision: false },
  { teamId: "t-2", teamName: "Đội Sóng", rank: 2, averageScore: 8.4, tieNeedsDecision: false },
  { teamId: "t-3", teamName: "Đội Mây", rank: 3, averageScore: 8.2, tieNeedsDecision: false },
];

// API-101: `{ data, tieGroups }`.
function rankingsBody(over: Record<string, unknown> = {}) {
  return { data: TEAMS, tieGroups: [], ...over };
}

const EMPTY_PREVIEW = { stale: false, publicLayer: [], privateLayer: [] };

// API-103: lớp 1 chỉ có đội đạt giải hoặc đi tiếp, lớp 2 có mọi đội của bản Dự thảo.
const PREVIEW = {
  stale: false,
  publicLayer: [
    {
      teamId: "t-1",
      teamName: "Đội Xanh Lá",
      outcome: "AWARDED",
      awardTitle: "Giải Nhất",
      publicSummary: "Ứng dụng cảnh báo giờ cao điểm.",
    },
    {
      teamId: "t-2",
      teamName: "Đội Sóng",
      outcome: "ADVANCED",
      awardTitle: null,
      publicSummary: null,
    },
  ],
  privateLayer: [
    {
      resultId: "r-1",
      teamId: "t-1",
      teamName: "Đội Xanh Lá",
      outcome: "AWARDED",
      awardTitle: "Giải Nhất",
      councilComment: "Rất khả thi.",
    },
    {
      resultId: "r-2",
      teamId: "t-2",
      teamName: "Đội Sóng",
      outcome: "ADVANCED",
      awardTitle: null,
      councilComment: null,
    },
    {
      resultId: "r-3",
      teamId: "t-3",
      teamName: "Đội Mây",
      outcome: "ELIMINATED",
      awardTitle: null,
      councilComment: "Cần làm rõ mô hình doanh thu.",
    },
  ],
};

async function mockSession(page: Page) {
  await page.route(SESSION_URL, (route) =>
    route.fulfill({ status: 200, json: { csrfToken: CSRF, consentRequired: false } }),
  );
  // Trang còn tải ảnh đội và giải phụ; để trống cho khỏi lẫn với thông báo lỗi cần xét.
  await page.route("**/results/photos", (route) => route.fulfill({ json: { items: [] } }));
  await page.route("**/extra-awards", (route) => route.fulfill({ json: { items: [], teams: [] } }));
}

/** Trả lần lượt từng phản hồi API-103 (lần đầu khi tải trang), lặp lại phản hồi cuối. */
async function mockPreview(page: Page, ...responses: unknown[]) {
  const queue = responses.length > 0 ? responses : [EMPTY_PREVIEW];
  let calls = 0;
  await page.route(PREVIEW_URL, (route) => {
    const json = queue[Math.min(calls, queue.length - 1)];
    calls += 1;
    return route.fulfill({ status: 200, json });
  });
}

async function mockRankings(
  page: Page,
  over: Record<string, unknown> = {},
  ...previews: unknown[]
) {
  await mockSession(page);
  await mockPreview(page, ...previews);
  await page.route(RANKINGS_URL, (route) =>
    route.fulfill({ status: 200, json: rankingsBody(over) }),
  );
}

const NOT_FINALIZED_BLOCK =
  "Điểm của vòng chưa chốt nên chưa thể công bố. Khóa lại các bảng điểm đã mở rồi lưu lại Dự thảo.";

const main = (page: Page) => page.getByRole("main");

async function fillValidDraft(page: Page) {
  await main(page).getByLabel("Kết quả của Đội Xanh Lá").selectOption("AWARDED");
  await main(page).getByLabel("Giải của Đội Xanh Lá", { exact: true }).selectOption("Giải Nhất");
  await main(page)
    .getByLabel("Nhận xét của Hội đồng chấm cho Đội Xanh Lá (chỉ đội này thấy)")
    .fill("Rất khả thi.");
  await main(page).getByLabel("Kết quả của Đội Sóng").selectOption("ADVANCED");
  await main(page).getByLabel("Kết quả của Đội Mây").selectOption("ELIMINATED");
}

async function saveDraft(page: Page) {
  await page.route(RESULTS_URL, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({ status: 200, json: { data: [] } })
      : route.fallback(),
  );
  await mockPreview(page, PREVIEW);
  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(main(page).getByText("Đã lưu Kết quả Dự thảo")).toBeVisible();
}

test("đang tải rồi hiện bảng xếp hạng đúng thứ tự backend trả, đạt axe", async ({ page }, info) => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await mockSession(page);
  await mockPreview(page);
  await page.route(RANKINGS_URL, async (route) => {
    await gate;
    await route.fulfill({ status: 200, json: rankingsBody() });
  });
  await page.goto(PAGE_URL);
  await expect(
    main(page).getByRole("status").filter({ hasText: "Đang tải bảng xếp hạng" }),
  ).toBeAttached();
  release();
  await expect(main(page).getByRole("heading", { level: 1 })).toContainText("Kết quả vòng thi");
  const ranks = await main(page).locator("tbody tr > td:first-child").allTextContents();
  expect(ranks).toEqual(["1", "2", "3"]);
  await expect(main(page).getByText("Chưa lưu Dự thảo")).toBeVisible();
  await expectNoWcagViolations(page, info);
});

test("không có vòng thi trên đường dẫn: báo chưa chọn vòng", async ({ page }) => {
  await page.goto("/organizer/competitions/c-1/results");
  await expect(main(page).getByText("Chưa chọn vòng thi")).toBeVisible();
});

test("chưa có bảng điểm khóa: trạng thái trống", async ({ page }) => {
  await mockRankings(page, { data: [] });
  await page.goto(PAGE_URL);
  await expect(main(page).getByText("Chưa có đội nào để xếp hạng")).toBeVisible();
});

test("còn bảng điểm chưa khóa: lỗi kèm hướng dẫn và mã tương quan, Thử lại tải lại được", async ({
  page,
}) => {
  await mockSession(page);
  await mockPreview(page);
  let calls = 0;
  await page.route(RANKINGS_URL, (route) => {
    calls += 1;
    return calls === 1
      ? route.fulfill({
          status: 409,
          json: {
            errorCode: "SCORING_INCOMPLETE",
            message: "Còn bảng điểm chưa khóa nên chưa thể tổng hợp kết quả.",
            hint: "Xem danh sách bảng điểm chưa khóa và nhắc giám khảo hoàn tất.",
            correlationId: "c-8f21",
          },
        })
      : route.fulfill({ status: 200, json: rankingsBody() });
  });
  await page.goto(PAGE_URL);
  const alert = main(page).getByRole("alert");
  await expect(alert).toContainText("Còn bảng điểm chưa khóa");
  await expect(alert).not.toContainText("c-8f21");
  await alert.getByRole("button", { name: "Thử lại" }).click();
  await expect(main(page).getByRole("heading", { level: 1 })).toContainText("Kết quả vòng thi");
});

test("đội ngoài phạm vi: trang chung không tìm thấy", async ({ page }) => {
  await mockSession(page);
  await mockPreview(page);
  await page.route(RANKINGS_URL, (route) =>
    route.fulfill({ status: 404, json: { errorCode: "NOT_FOUND", message: "m", hint: "h" } }),
  );
  await page.goto(PAGE_URL);
  await expect(
    main(page)
      .getByText(/Không tìm thấy/)
      .first(),
  ).toBeVisible();
});

test("lưu Dự thảo: kiểm tra bắt buộc, gửi đúng thân PUT kèm CSRF, rồi xem trước hai lớp", async ({
  page,
}, info) => {
  await mockRankings(page, {}, EMPTY_PREVIEW, PREVIEW);
  let headers: Record<string, string> = {};
  let body: unknown;
  await page.route(RESULTS_URL, (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    headers = route.request().headers();
    body = route.request().postDataJSON();
    return route.fulfill({ status: 200, json: { data: [] } });
  });
  await page.goto(PAGE_URL);

  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(main(page).getByText("Chọn kết quả cho đội này.").first()).toBeVisible();
  await main(page).getByLabel("Kết quả của Đội Xanh Lá").selectOption("AWARDED");
  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(main(page).getByText("Chọn giải khi chọn Đạt giải.")).toBeVisible();
  expect(body).toBeUndefined();

  await fillValidDraft(page);
  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(main(page).getByText("Đã lưu Kết quả Dự thảo")).toBeVisible();
  expect(headers["x-csrf-token"]).toBe(CSRF);
  expect(body).toMatchObject({
    results: [
      {
        teamId: "t-1",
        outcome: "AWARDED",
        awardTitle: null,
        medal: "GOLD",
        councilComment: "Rất khả thi.",
      },
      { teamId: "t-2", outcome: "ADVANCED", awardTitle: null, councilComment: null },
      { teamId: "t-3", outcome: "ELIMINATED", awardTitle: null, publicSummary: null },
    ],
    tieDecisions: [],
  });
  await expect(main(page).getByText("Dự thảo, chưa công bố")).toBeVisible();
  await expect(main(page).getByRole("heading", { name: "Bảng công khai" })).toBeVisible();
  await expect(main(page).getByRole("heading", { name: "Thông báo riêng từng đội" })).toBeVisible();
  await expect(main(page).getByText("Nhận xét của Hội đồng chấm: Rất khả thi.")).toBeVisible();
  await expect(
    main(page)
      .getByText(/Điểm TB|8,75/)
      .first(),
  ).toBeVisible();
  await expectNoWcagViolations(page, info);
});

test("lưu Dự thảo lỗi: giữ nguyên lựa chọn và hiện lý do", async ({ page }) => {
  await mockRankings(page);
  await page.route(RESULTS_URL, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({
          status: 400,
          json: {
            errorCode: "VALIDATION_ERROR",
            message: "Thiếu tên giải.",
            hint: "Nhập tên giải.",
            correlationId: "c-1",
          },
        })
      : route.fallback(),
  );
  await page.goto(PAGE_URL);
  await fillValidDraft(page);
  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(main(page).getByRole("alert")).toContainText("Thiếu tên giải.");
  await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toHaveValue("ADVANCED");
});

test("đồng điểm: bắt buộc lý do, đổi thứ tự bằng nút và gửi tieDecisions", async ({ page }) => {
  await mockRankings(
    page,
    {
      data: [
        TEAMS[0],
        { ...TEAMS[1], rank: 2, averageScore: 8.4, tieNeedsDecision: true },
        { ...TEAMS[2], rank: 2, averageScore: 8.4, tieNeedsDecision: true },
      ],
      tieGroups: [{ rank: 2, teamIds: ["t-2", "t-3"] }],
    },
    EMPTY_PREVIEW,
    PREVIEW,
  );
  let body: { tieDecisions?: unknown } = {};
  await page.route(RESULTS_URL, (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    body = route.request().postDataJSON() as typeof body;
    return route.fulfill({ status: 200, json: { data: [] } });
  });
  await page.goto(PAGE_URL);
  await expect(main(page).getByText("Đồng hạng, Ban tổ chức quyết định thứ tự")).toHaveCount(2);
  await fillValidDraft(page);
  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(
    main(page).getByText("Ghi lý do khi quyết định thứ tự các đội đồng điểm."),
  ).toBeVisible();
  await main(page).getByRole("button", { name: "Đưa Đội Mây lên trên" }).click();
  await main(page).getByLabel("Lý do quyết định thứ tự nhóm 1").fill("Mô hình khả thi hơn");
  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(main(page).getByText("Đã lưu Kết quả Dự thảo")).toBeVisible();
  expect(body.tieDecisions).toEqual([
    { teamIds: ["t-2", "t-3"], orderedTeamIds: ["t-3", "t-2"], reason: "Mô hình khả thi hơn" },
  ]);
});

test("công bố ngay: hộp thoại nói rõ không thể hoàn tác, bàn phím dùng được, chống gửi lặp", async ({
  page,
}, info) => {
  await mockRankings(page);
  let calls = 0;
  let key = "";
  let body: unknown;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(PUBLISH_URL, async (route) => {
    calls += 1;
    key = route.request().headers()["idempotency-key"] ?? "";
    body = route.request().postDataJSON();
    await gate;
    await route.fulfill({
      status: 200,
      json: {
        status: "PUBLISHED",
        roundId: ROUND,
        resultCount: 3,
        publishedAt: "2027-01-20T13:00:00.000Z",
      },
    });
  });
  await page.goto(PAGE_URL);
  await expect(main(page).getByText("Lưu Kết quả Dự thảo trước khi công bố.")).toBeVisible();
  await fillValidDraft(page);
  await saveDraft(page);

  const open = main(page).getByRole("button", { name: "Công bố ngay" }).last();
  await open.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Công bố kết quả?" });
  await expect(dialog).toContainText("không thể hoàn tác");
  await expect(dialog).toContainText("3 đội");
  await expectNoWcagViolations(page, info);
  const confirm = dialog.getByRole("button", { name: "Công bố cho 3 đội" });
  await confirm.focus();
  await page.keyboard.press("Enter");
  await confirm.click({ force: true }).catch(() => undefined);
  await expect(confirm).toHaveAttribute("aria-busy", "true");
  release();
  await expect(main(page).getByText("Đã công bố", { exact: false }).first()).toBeVisible();
  expect(calls).toBe(1);
  expect(key).toMatch(/^[0-9a-f-]{36}$/);
  expect(body).toEqual({});
  await expect(main(page).getByRole("button", { name: "Lưu Dự thảo" })).toHaveCount(0);
  await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toBeDisabled();
});

test("công bố lỗi: nêu Kết quả vẫn ở Dự thảo kèm lý do; thử lại dùng cùng Idempotency-Key", async ({
  page,
}) => {
  await mockRankings(page);
  const keys: string[] = [];
  await page.route(PUBLISH_URL, (route) => {
    keys.push(route.request().headers()["idempotency-key"] ?? "");
    return keys.length === 1
      ? route.fulfill({
          status: 500,
          json: {
            errorCode: "INTERNAL_ERROR",
            message: "Không công bố được do lỗi hệ thống.",
            hint: "Thử lại sau ít phút.",
            correlationId: "c-8f21",
          },
        })
      : route.fulfill({
          status: 200,
          json: {
            status: "PUBLISHED",
            roundId: ROUND,
            resultCount: 3,
            publishedAt: "2027-01-20T13:00:00.000Z",
          },
        });
  });
  await page.goto(PAGE_URL);
  await fillValidDraft(page);
  await saveDraft(page);
  await main(page).getByRole("button", { name: "Công bố ngay" }).last().click();
  await page.getByRole("button", { name: "Công bố cho 3 đội" }).click();
  const alert = main(page).getByRole("alert").filter({ hasText: "Kết quả vẫn ở Dự thảo" });
  await expect(alert).toContainText("Không công bố được do lỗi hệ thống.");
  await expect(alert).toContainText("c-8f21");
  await expect(main(page).getByText("Dự thảo, chưa công bố")).toBeVisible();
  await alert.getByRole("button", { name: "Thử lại" }).click();
  await page.getByRole("button", { name: "Công bố cho 3 đội" }).click();
  await expect(main(page).getByText("Đã công bố", { exact: false }).first()).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
});

test("hẹn giờ theo giờ Việt Nam dù máy ở múi giờ khác, rồi hiện trạng thái đã hẹn", async ({
  page,
}, info) => {
  await mockRankings(page);
  let body: { publishAt?: string } = {};
  await page.route(PUBLISH_URL, (route) => {
    body = route.request().postDataJSON() as typeof body;
    return route.fulfill({
      status: 202,
      json: { status: "SCHEDULED", roundId: ROUND, publishAt: body.publishAt },
    });
  });
  await page.goto(PAGE_URL);
  await fillValidDraft(page);
  await saveDraft(page);
  await main(page).getByRole("radio", { name: "Hẹn giờ" }).check();
  await main(page).getByRole("button", { name: "Hẹn giờ công bố" }).click();
  await expect(main(page).getByText("Chọn ngày và giờ công bố")).toBeVisible();
  await main(page).getByLabel("Giờ công bố (giờ Việt Nam, GMT+7)").fill("2099-01-20T20:00");
  await main(page).getByRole("button", { name: "Hẹn giờ công bố" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("20:00 20/01/2099 (GMT+7)");
  await dialog.getByRole("button", { name: "Hẹn giờ công bố cho 3 đội" }).click();
  await expect(main(page).getByText("Sẽ công bố lúc 20:00 20/01/2099 (GMT+7)")).toBeVisible();
  expect(body.publishAt).toBe("2099-01-20T13:00:00.000Z");
  await expect(main(page).getByText("Đã hẹn giờ").first()).toBeVisible();
  await expectNoWcagViolations(page, info);
});

test("giờ hẹn trong quá khứ bị chặn trước khi gọi API", async ({ page }) => {
  await mockRankings(page);
  let calls = 0;
  await page.route(PUBLISH_URL, (route) => {
    calls += 1;
    return route.fulfill({ status: 202, json: { status: "SCHEDULED" } });
  });
  await page.goto(PAGE_URL);
  await fillValidDraft(page);
  await saveDraft(page);
  await main(page).getByRole("radio", { name: "Hẹn giờ" }).check();
  await main(page).getByLabel("Giờ công bố (giờ Việt Nam, GMT+7)").fill("2020-01-01T08:00");
  await main(page).getByRole("button", { name: "Hẹn giờ công bố" }).click();
  await expect(main(page).getByText(/ở tương lai/)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(calls).toBe(0);
});

test("tải lại trang: khôi phục Dự thảo đã lưu từ API-103 và cảnh báo khi điểm đã đổi", async ({
  page,
}, info) => {
  await mockRankings(page, {}, { ...PREVIEW, stale: true });
  await page.goto(PAGE_URL);
  await expect(main(page).getByText("Dự thảo, chưa công bố")).toBeVisible();
  await expect(main(page).getByLabel("Kết quả của Đội Xanh Lá")).toHaveValue("AWARDED");
  await expect(main(page).getByLabel("Giải của Đội Xanh Lá", { exact: true })).toHaveValue("GOLD");
  await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toHaveValue("ADVANCED");
  await expect(main(page).getByLabel("Kết quả của Đội Mây")).toHaveValue("ELIMINATED");
  await expect(main(page).getByText("Nhận xét của Hội đồng chấm: Rất khả thi.")).toBeVisible();
  await expect(main(page).getByText(/Có bảng điểm vừa mở khóa hoặc vừa sửa/)).toBeVisible();
  await expect(main(page).getByText(NOT_FINALIZED_BLOCK)).toBeVisible();
  await expectNoWcagViolations(page, info);
});

test("lưu Dự thảo khi vòng đã công bố: chuyển sang chỉ đọc", async ({ page }) => {
  await mockRankings(page);
  await page.route(RESULTS_URL, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({
          status: 409,
          json: {
            errorCode: "RESULTS_ALREADY_PUBLISHED",
            message: "Kết quả vòng thi đã được công bố.",
            hint: "Tải lại trang để xem kết quả đã công bố.",
          },
        })
      : route.fallback(),
  );
  await page.goto(PAGE_URL);
  await fillValidDraft(page);
  await main(page).getByRole("button", { name: "Lưu Dự thảo" }).click();
  await expect(main(page).getByRole("alert")).toContainText("Kết quả vòng thi đã được công bố.");
  await expect(main(page).getByRole("button", { name: "Lưu Dự thảo" })).toHaveCount(0);
  await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toBeDisabled();
});

test("tải lại vòng đã công bố giữ trạng thái chỉ đọc", async ({ page }) => {
  await mockRankings(
    page,
    {},
    { ...EMPTY_PREVIEW, publishAt: null, publishedAt: "2026-12-20T13:00:00.000Z" },
  );
  await page.goto(PAGE_URL);
  await expect(main(page).getByText(/Đã công bố lúc/)).toBeVisible();
  await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toBeDisabled();
});

test("hẹn giờ rồi hủy lịch mở lại Dự thảo", async ({ page }, info) => {
  await mockRankings(page);
  await page.route(PUBLISH_URL, (route) => {
    const body = route.request().postDataJSON() as { publishAt?: string; cancelSchedule?: true };
    return body.cancelSchedule
      ? route.fulfill({ status: 200, json: { status: "CANCELLED", roundId: ROUND } })
      : route.fulfill({
          status: 202,
          json: { status: "SCHEDULED", roundId: ROUND, publishAt: body.publishAt },
        });
  });
  await page.goto(PAGE_URL);
  await fillValidDraft(page);
  await saveDraft(page);
  await main(page).getByRole("radio", { name: "Hẹn giờ" }).check();
  await main(page).getByLabel("Giờ công bố (giờ Việt Nam, GMT+7)").fill("2099-01-20T20:00");
  await main(page).getByRole("button", { name: "Hẹn giờ công bố" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Hẹn giờ công bố cho 3 đội" }).click();
  await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toBeDisabled();
  await mockPreview(page, { ...PREVIEW, publishAt: "2099-01-20T13:00:00.000Z", publishedAt: null });
  await page.reload();
  await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toBeDisabled();
  const cancel = main(page).getByRole("button", { name: "Hủy lịch công bố" });
  await cancel.click();
  const dialog = page.getByRole("dialog", { name: "Hủy lịch công bố?" });
  await expectNoWcagViolations(page, info);
  await dialog.getByRole("button", { name: "Giữ lịch" }).click();
  await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toBeDisabled();
  await cancel.click();
  await dialog.getByRole("button", { name: "Hủy lịch công bố" }).click();
  await expect(main(page).getByText("Đã hủy lịch. Kết quả vẫn ở Dự thảo.")).toBeVisible();
  await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toBeEnabled();
});

for (const mode of ["now", "schedule"] as const) {
  test(`409 điểm chưa chốt khi ${mode === "now" ? "công bố ngay" : "hẹn giờ"}: giữ Dự thảo và chặn công bố`, async ({
    page,
  }) => {
    await mockRankings(page);
    let calls = 0;
    await page.route(PUBLISH_URL, (route) => {
      calls += 1;
      return route.fulfill({
        status: 409,
        json: {
          errorCode: "SCORES_NOT_FINALIZED",
          message: "Điểm của vòng chưa chốt nên chưa thể công bố kết quả.",
          hint: "Khóa lại các bảng điểm đã mở, lưu lại Kết quả Dự thảo rồi công bố hoặc hẹn giờ lại.",
          correlationId: "c-77",
        },
      });
    });
    await page.goto(PAGE_URL);
    await fillValidDraft(page);
    await saveDraft(page);
    if (mode === "schedule") {
      await main(page).getByRole("radio", { name: "Hẹn giờ" }).check();
      await main(page).getByLabel("Giờ công bố (giờ Việt Nam, GMT+7)").fill("2099-01-20T20:00");
      await main(page).getByRole("button", { name: "Hẹn giờ công bố" }).click();
      await page.getByRole("button", { name: "Hẹn giờ công bố cho 3 đội" }).click();
    } else {
      await main(page).getByRole("button", { name: "Công bố ngay" }).last().click();
      await page.getByRole("button", { name: "Công bố cho 3 đội" }).click();
    }
    const alert = main(page).getByRole("alert").filter({ hasText: "Điểm chưa chốt" });
    await expect(alert).toContainText("Kết quả vẫn ở Dự thảo");
    await expect(alert).toContainText("Điểm của vòng chưa chốt nên chưa thể công bố kết quả.");
    await expect(alert).toContainText("Khóa lại các bảng điểm đã mở");
    await expect(alert).not.toContainText("c-77");
    await expect(alert.getByRole("button", { name: "Thử lại" })).toHaveCount(0);
    await expect(main(page).getByText("Dự thảo, chưa công bố")).toBeVisible();
    await expect(main(page).getByText("Đã hẹn giờ")).toHaveCount(0);
    await expect(main(page).getByLabel("Kết quả của Đội Sóng")).toBeEnabled();
    await expect(main(page).getByText(NOT_FINALIZED_BLOCK)).toBeVisible();
    expect(calls).toBe(1);
  });
}

for (const lost of [true, false]) {
  test(
    lost ? "mất phản hồi không xác nhận rollback" : "409 đã công bố không hiện Dự thảo",
    async ({ page }) => {
      await mockRankings(page);
      await page.route(PUBLISH_URL, (route) =>
        lost
          ? route.abort()
          : route.fulfill({
              status: 409,
              json: {
                errorCode: "RESULTS_ALREADY_PUBLISHED",
                message: "Vòng thi đã công bố.",
                hint: "Tải lại trang.",
              },
            }),
      );
      await page.goto(PAGE_URL);
      await fillValidDraft(page);
      await saveDraft(page);
      await main(page).getByRole("button", { name: "Công bố ngay" }).last().click();
      await page.getByRole("button", { name: "Công bố cho 3 đội" }).click();
      const alert = main(page).getByRole("alert");
      await expect(alert).toContainText(
        lost ? "Chưa rõ kết quả công bố" : "Kết quả đã được công bố",
      );
      await expect(alert).not.toContainText("Kết quả vẫn ở Dự thảo");
      await expect(main(page).getByText("Dự thảo, chưa công bố")).toHaveCount(0);
      await expect(main(page).getByRole("button", { name: "Lưu Dự thảo" })).toHaveCount(0);
      await expect(main(page).getByRole("button", { name: "Công bố ngay" })).toHaveCount(0);
    },
  );
}
