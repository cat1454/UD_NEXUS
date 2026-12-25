// E2E SC-38 Hàng đợi kiểm duyệt (T-109). API-123 đến API-126 được giả lập để kiểm đúng yêu cầu gửi đi và
// mọi trạng thái giao diện; đăng nhập Quản trị chạy thật (dev-login, cần CSDL đã seed).
import { expect, test, type Page, type Route, type TestInfo } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

const REPORT_ID = "0193b000-0000-7000-8000-000000000011";
const SECOND_REPORT_ID = "0193b000-0000-7000-8000-000000000012";
const APPEAL_ID = "0193b000-0000-7000-8000-000000000021";
const IDENTITY_NAME = "Nguyễn Văn Kiểm Thử";
const EMPTY_PAGE = { data: [], meta: { page: 1, size: 20, total: 0, totalPages: 0 } };

function report(overrides: Record<string, unknown> = {}) {
  return {
    reportId: REPORT_ID,
    targetType: "DROP_MESSAGE",
    targetId: "0193b000-0000-7000-8000-000000000031",
    status: "AUTO_HIDDEN",
    createdAt: "2026-12-20T01:00:00.000Z",
    reportCount: 3,
    reasons: [{ code: "PERSONAL_INFO", detail: "Gửi số điện thoại trong phòng" }],
    evidenceSnapshot: {
      kind: "USER",
      body: "Gọi mình số 09xx nhé",
      alias: "Hổ Kinh doanh",
      createdAt: "2026-12-20T00:30:00.000Z",
    },
    priorSanctionsSummary: { WARNING: 1, ANON_RESTRICT_7D: 0, ACCOUNT_LOCK: 0 },
    ...overrides,
  };
}

const secondReport = report({
  reportId: SECOND_REPORT_ID,
  targetType: "FEED_POST",
  status: "OPEN",
  reportCount: 1,
  reasons: [{ code: "SPAM", detail: null }],
  evidenceSnapshot: { body: "Bài đăng spam", alias: "Mây Sáng" },
  priorSanctionsSummary: { WARNING: 0, ANON_RESTRICT_7D: 0, ACCOUNT_LOCK: 0 },
});

const appeal = {
  appealId: APPEAL_ID,
  status: "PENDING",
  statement: "Tôi không gửi thông tin liên hệ, xin xem lại.",
  createdAt: "2026-12-21T01:00:00.000Z",
  sanctionLevel: "ANON_RESTRICT_7D",
  sanctionEndsAt: "2026-12-27T01:00:00.000Z",
};

function pageOf(data: readonly unknown[]) {
  return { data, meta: { page: 1, size: 20, total: data.length, totalPages: data.length ? 1 : 0 } };
}

function problem(status: number, code: string, message: string) {
  return {
    status,
    json: { code, message, hint: "Tải lại danh sách rồi thử lại.", correlationId: "corr-t109" },
  };
}

async function devLogin(page: Page, account = "admin") {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const response = await page.request.post("/api/v1/auth/dev-login", {
    data: { account, returnTo: "/" },
    headers: { origin },
  });
  expect(response.ok(), "dev-login phải thành công (cần DB seed cục bộ)").toBe(true);
}

async function mockLists(
  page: Page,
  lists: { reports: () => readonly unknown[]; appeals: () => readonly unknown[] },
) {
  await page.route("**/api/v1/moderation/reports?**", (route) => {
    const status = new URL(route.request().url()).searchParams.get("status");
    const rows = lists
      .reports()
      .filter((row) => status === null || (row as { status: string }).status === status);
    return route.fulfill({ json: pageOf(rows) });
  });
  await page.route("**/api/v1/moderation/appeals?**", (route) =>
    route.fulfill({ json: pageOf(lists.appeals()) }),
  );
}

async function openReport(page: Page, body: string) {
  const row = page
    .getByRole("row")
    .or(page.getByRole("listitem"))
    .filter({ hasText: body, visible: true });
  await row.getByRole("button", { name: "Xem chi tiết" }).click();
  await expect(page.getByRole("heading", { name: "Chi tiết báo cáo" })).toBeFocused();
}

/** Cuộn hết trang trước khi quét để thanh điều hướng dưới (di động) không che một phần nút cuối. */
async function auditPage(page: Page, info: TestInfo) {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expectNoWcagViolations(page, info);
}

async function expectNoHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "trang không được tràn ngang").toBeLessThanOrEqual(0);
}

test("SC-38: danh tính chỉ hiện sau khi nhập lý do và API-124 thành công", async ({
  page,
}, info) => {
  await devLogin(page);
  await mockLists(page, { reports: () => [report(), secondReport], appeals: () => [] });
  const bodies: unknown[] = [];
  await page.route(`**/api/v1/moderation/reports/${REPORT_ID}/identity-reveal`, (route: Route) => {
    bodies.push(route.request().postDataJSON());
    expect(route.request().headers()["x-csrf-token"]).toBeTruthy();
    return route.fulfill(
      bodies.length === 1
        ? problem(500, "INTERNAL_ERROR", "Không ghi được nhật ký.")
        : {
            json: {
              userId: "0193b000-0000-7000-8000-000000000041",
              displayName: IDENTITY_NAME,
              university: "Trường Đại học Bách khoa",
            },
          },
    );
  });

  await page.goto("/admin/moderation");
  await expect(page.getByRole("tab", { name: "Báo cáo vi phạm 2 chờ" })).toBeVisible();
  await auditPage(page, info);
  await openReport(page, "Gọi mình số 09xx nhé");
  // Mở chi tiết không được bóp bảng làm cắt cột Thao tác (dưới 768 px bảng là danh sách thẻ, không kiểm).
  const tableOverflow = await page
    .getByRole("region", { name: "Nội dung bị báo cáo" })
    .evaluateAll((regions) => regions.map((el) => el.scrollWidth - el.clientWidth));
  expect(tableOverflow.every((overflow) => overflow <= 0)).toBe(true);
  await expect(page.getByText("Hổ Kinh doanh")).toBeVisible();
  await expect(page.getByText("1 cảnh cáo")).toBeVisible();
  await expect(page.getByText(IDENTITY_NAME)).toHaveCount(0);

  await page.getByRole("button", { name: "Xem danh tính thật" }).click();
  const dialog = page.getByRole("dialog");
  const submit = dialog.getByRole("button", { name: "Xem danh tính" });
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Lý do xem danh tính").fill("   ");
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Lý do xem danh tính").fill("  Xác minh tái phạm lần 2 ");
  await expectNoWcagViolations(page, info);

  await submit.click();
  await expect(dialog.getByRole("alert")).toContainText("Không ghi được nhật ký.");
  await expect(page.getByText(IDENTITY_NAME)).toHaveCount(0);
  await expect(dialog.getByLabel("Lý do xem danh tính")).toHaveValue("  Xác minh tái phạm lần 2 ");

  await submit.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(IDENTITY_NAME)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Chi tiết báo cáo" })).toBeFocused();
  await expect(page.getByText("Trường Đại học Bách khoa")).toBeVisible();
  expect(bodies).toEqual([
    { reason: "Xác minh tái phạm lần 2" },
    { reason: "Xác minh tái phạm lần 2" },
  ]);
  await auditPage(page, info);
  await expectNoHorizontalScroll(page);

  // Chuyển sang báo cáo khác rồi quay lại: phải xin xem lại, không giữ danh tính cũ.
  await openReport(page, "Bài đăng spam");
  await expect(page.getByText(IDENTITY_NAME)).toHaveCount(0);
  await openReport(page, "Gọi mình số 09xx nhé");
  await expect(page.getByText(IDENTITY_NAME)).toHaveCount(0);
});

test("SC-38: kết luận vi phạm đúng bậc kế tiếp, gặp 409 thì tải lại được", async ({
  page,
}, info) => {
  await devLogin(page);
  let rows: unknown[] = [report(), secondReport];
  await mockLists(page, { reports: () => rows, appeals: () => [] });
  const bodies: unknown[] = [];
  await page.route("**/api/v1/moderation/reports/*/resolve", (route) => {
    bodies.push(route.request().postDataJSON());
    if (bodies.length === 1) {
      return route.fulfill(problem(409, "CONFLICT", "Báo cáo đã được xử lý ở nơi khác."));
    }
    rows = bodies.length === 2 ? [secondReport] : [];
    return route.fulfill({
      json: {
        reportId: REPORT_ID,
        resolvedReportCount: bodies.length === 2 ? 3 : 1,
        verdict: bodies.length === 2 ? "VIOLATION" : "DISMISS",
        sanctionLevel: bodies.length === 2 ? "ANON_RESTRICT_7D" : null,
      },
    });
  });

  await page.goto("/admin/moderation");
  await openReport(page, "Gọi mình số 09xx nhé");
  await page.getByRole("button", { name: "Kết luận báo cáo" }).click();
  const dialog = page.getByRole("dialog");
  for (const radio of await dialog.getByRole("radio").all()) await expect(radio).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Ghi quyết định" })).toBeDisabled();
  await dialog.getByRole("radio", { name: "Vi phạm: hạn chế ẩn danh 7 ngày" }).check();
  await expect(dialog.getByRole("button", { name: "Xử lý vi phạm" })).toBeDisabled();
  await dialog.getByLabel("Lý do kết luận").fill("Cố ý gửi số điện thoại");
  await expectNoWcagViolations(page, info);
  await expectNoHorizontalScroll(page);
  await dialog.getByRole("button", { name: "Xử lý vi phạm" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Báo cáo đã được xử lý ở nơi khác.");
  await dialog.getByRole("button", { name: "Tải lại danh sách" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Chi tiết báo cáo" })).toHaveCount(0);

  await openReport(page, "Gọi mình số 09xx nhé");
  await page.getByRole("button", { name: "Kết luận báo cáo" }).click();
  await dialog.getByRole("radio", { name: "Vi phạm: hạn chế ẩn danh 7 ngày" }).check();
  await dialog.getByLabel("Lý do kết luận").fill("Cố ý gửi số điện thoại");
  await dialog.getByRole("button", { name: "Xử lý vi phạm" }).click();
  await expect(
    page.getByText("Đã xử lý 3 báo cáo: vi phạm, áp dụng hạn chế ẩn danh 7 ngày."),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Báo cáo vi phạm 1 chờ" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Danh sách báo cáo" })).toBeFocused();

  // Bác bỏ: ghi chú không bắt buộc và không gửi chế tài.
  await openReport(page, "Bài đăng spam");
  await page.getByRole("button", { name: "Kết luận báo cáo" }).click();
  await dialog.getByRole("radio", { name: "Không vi phạm: bác bỏ báo cáo" }).check();
  await dialog.getByRole("button", { name: "Bác bỏ báo cáo" }).click();
  await expect(page.getByText("Không còn báo cáo cần xử lý")).toBeVisible();
  expect(bodies.slice(1)).toEqual([
    {
      verdict: "VIOLATION",
      sanctionLevel: "ANON_RESTRICT_7D",
      note: "Cố ý gửi số điện thoại",
    },
    { verdict: "DISMISS" },
  ]);
});

test("SC-38: chấp nhận khiếu nại bắt buộc có lý do", async ({ page }, info) => {
  await devLogin(page);
  let appeals: unknown[] = [appeal];
  await mockLists(page, { reports: () => [], appeals: () => appeals });
  const bodies: unknown[] = [];
  await page.route(`**/api/v1/moderation/appeals/${APPEAL_ID}`, (route) => {
    expect(route.request().method()).toBe("PATCH");
    bodies.push(route.request().postDataJSON());
    appeals = [];
    return route.fulfill({
      json: {
        appealId: APPEAL_ID,
        status: "ACCEPTED",
        accountStatus: "ACTIVE",
        contentRestored: true,
      },
    });
  });

  await page.goto("/admin/moderation");
  await page.getByRole("tab", { name: "Báo cáo vi phạm" }).press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Khiếu nại 1 chờ" })).toBeFocused();
  await expect(page).toHaveURL(/\/admin\/moderation\?tab=appeals$/);
  await expect(page.getByRole("button", { name: "Xử lý khiếu nại" })).toBeVisible();
  await auditPage(page, info);
  await expectNoHorizontalScroll(page);
  await page.getByRole("button", { name: "Xử lý khiếu nại" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(appeal.statement)).toBeVisible();
  await dialog.getByRole("radio", { name: "Chấp nhận và cho nội dung hiện lại" }).check();
  const submit = dialog.getByRole("button", { name: "Thu hồi quyết định" });
  await expect(submit).toBeDisabled();
  await dialog.getByLabel("Lý do quyết định").fill("Bằng chứng không đủ");
  await expectNoWcagViolations(page, info);
  await submit.click();
  await expect(
    page.getByText(/Đã chấp nhận khiếu nại và thu hồi quyết định xử lý\./),
  ).toBeVisible();
  await expect(page.getByText("Không còn khiếu nại chờ xử lý")).toBeVisible();
  await expect(page.getByRole("group", { name: "Danh sách khiếu nại" })).toBeFocused();
  expect(bodies).toEqual([
    { decision: "ACCEPT", restoreContent: true, note: "Bằng chứng không đủ" },
  ]);
});

test("SC-38: khung xương khi tải, lỗi API có thử lại, lọc gửi đúng tham số", async ({
  page,
}, info) => {
  await devLogin(page);
  const queries: string[] = [];
  let failing = true;
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/moderation/appeals?**", (route) =>
    route.fulfill({ json: EMPTY_PAGE }),
  );
  await page.route("**/api/v1/moderation/reports?**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("size") === "1") return route.fulfill({ json: EMPTY_PAGE });
    queries.push(params.toString());
    if (failing) {
      await held;
      return route.fulfill(problem(503, "SERVICE_UNAVAILABLE", "Dịch vụ đang bận."));
    }
    return route.fulfill({ json: EMPTY_PAGE });
  });
  try {
    await page.goto("/admin/moderation");
    await expect(page.getByText("Đang tải hàng đợi kiểm duyệt")).toBeAttached();
    await expect(page.getByText("Không còn báo cáo cần xử lý")).toHaveCount(0);
    release();
    const alert = page.getByRole("alert").filter({ hasText: "Dịch vụ đang bận." });
    await expect(alert).toContainText("corr-t109");
    await auditPage(page, info);
    failing = false;
    await alert.getByRole("button", { name: "Thử lại" }).click();
    await expect(page.getByText("Không còn báo cáo cần xử lý")).toBeVisible();
    await page.getByRole("button", { name: "Tạm ẩn tự động" }).click();
    await page.getByLabel("Nơi đăng").selectOption("FEED_POST");
    await expect(page.getByText("Không có báo cáo phù hợp bộ lọc")).toBeVisible();
    expect(queries.at(-1)).toBe("page=1&size=20&status=AUTO_HIDDEN&targetType=FEED_POST");
  } finally {
    release();
  }
});

test("SC-38: người không có vai trò Quản trị nhận 404", async ({ page }) => {
  await devLogin(page, "btc");
  const response = await page.goto("/admin/moderation");
  expect(response?.status()).toBe(404);
});
