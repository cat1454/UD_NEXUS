import { expect, test, type Page } from "@playwright/test";

import { expectNoWcagViolations } from "./axe";

const ADMIN_ID = "0193b000-0000-7000-8000-000000000001";
const TARGET_ID = "0193b000-0000-7000-8000-000000000002";

async function devLogin(page: Page) {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const response = await page.request.post("/api/v1/auth/dev-login", {
    data: { account: "admin", returnTo: "/admin/audit-logs" },
    headers: { origin },
  });
  expect(response.ok(), "dev-login admin phải thành công (cần DB seed cục bộ)").toBe(true);
}

test("SC-39: lọc, phân trang, xem chi tiết, kiểm tra toàn vẹn và hiển thị responsive", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await devLogin(page);
  const requests: URL[] = [];
  await page.route("**/api/v1/admin/audit-logs?**", async (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    await route.fulfill({
      json: {
        data: [
          {
            id: "42",
            actorId: ADMIN_ID,
            actorRole: "ADMIN",
            action: "IDENTITY_VIEWED",
            targetType: "MODERATION_REPORT",
            targetId: TARGET_ID,
            reason: "Đối chiếu báo cáo vi phạm",
            beforeData: { status: "OPEN" },
            afterData: { reviewed: true },
            ipAddress: null,
            correlationId: null,
            createdAt: "2026-12-20T01:00:00.000Z",
            prevHash: "0".repeat(64),
            rowHash: "a".repeat(64),
          },
        ],
        meta: {
          page: Number(url.searchParams.get("page") ?? 1),
          size: 20,
          total: 40,
          totalPages: 2,
        },
      },
    });
  });
  await page.route("**/api/v1/admin/audit-logs/integrity**", (route) =>
    route.fulfill({ json: { valid: false, checkedCount: 4, firstBrokenId: "40" } }),
  );

  await page.goto("/admin/audit-logs");
  await expect(page.getByRole("heading", { name: "Nhật ký kiểm toán", level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Nhật ký kiểm toán Đại học Đà Nẵng" })
      .getByText("IDENTITY_VIEWED"),
  ).toBeVisible();
  await page.getByLabel("ID người thực hiện (actorId)").fill(ADMIN_ID);
  await page.getByLabel("Mã hành động").fill("IDENTITY_VIEWED");
  await page.getByLabel("Từ thời điểm").fill("2026-12-19T00:00");
  await page.getByLabel("Đến thời điểm").fill("2026-12-21T00:00");
  await page.getByRole("button", { name: "Lọc nhật ký" }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get("actorId")).toBe(ADMIN_ID);
  await expect.poll(() => requests.at(-1)?.searchParams.get("action")).toBe("IDENTITY_VIEWED");
  await expect
    .poll(() => requests.at(-1)?.searchParams.get("from"))
    .toBe(new Date("2026-12-19T00:00").toISOString());
  await expect
    .poll(() => requests.at(-1)?.searchParams.get("to"))
    .toBe(new Date("2026-12-21T00:00").toISOString());
  const expectedParams = new URLSearchParams(requests.at(-1)?.search);
  await page.getByRole("button", { name: "Trang sau" }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get("page")).toBe("2");
  for (const key of ["actorId", "action", "from", "to"]) {
    expect(requests.at(-1)?.searchParams.get(key)).toBe(expectedParams.get(key));
  }
  await page.getByRole("button", { name: "Trang trước" }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get("page")).toBe("1");
  await page.getByRole("button", { name: "Trang sau" }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get("page")).toBe("2");
  await page.getByLabel("Mã hành động").fill("OTHER");
  await page.getByRole("button", { name: "Lọc nhật ký" }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get("action")).toBe("OTHER");
  expect(requests.at(-1)?.searchParams.get("page")).toBe("1");
  await page.getByRole("button", { name: "Xem trước/sau bản ghi 42" }).click();
  const detail = page.getByRole("dialog", { name: "Chi tiết bản ghi kiểm toán" });
  await expect(detail.getByText("Đối chiếu báo cáo vi phạm")).toBeVisible();
  await expect(detail.getByText('{\n  "status": "OPEN"\n}')).toBeVisible();
  await expect(detail.getByText('{\n  "reviewed": true\n}')).toBeVisible();
  await expectNoWcagViolations(page, info);
  await page.screenshot({ path: info.outputPath("t-095-sc39-desktop-1280.png"), fullPage: true });
  await page.getByRole("button", { name: "Đóng" }).click();

  await page.getByRole("button", { name: "Kiểm tra toàn vẹn chuỗi" }).click();
  await expect(page.getByText(/Phát hiện lỗi toàn vẹn tại bản ghi đầu tiên #40/)).toBeVisible();
  await expectNoWcagViolations(page, info);

  await page.setViewportSize({ width: 375, height: 812 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBe(0);
  await page.screenshot({ path: info.outputPath("t-095-sc39-mobile-375.png"), fullPage: true });
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

for (const staleOutcome of ["success", "error"] as const) {
  test(`SC-39: bỏ qua phản hồi API-128 cũ (${staleOutcome}) khi đổi khoảng thời gian`, async ({
    page,
  }) => {
    await devLogin(page);
    await page.route("**/api/v1/admin/audit-logs?**", (route) =>
      route.fulfill({ json: { data: [], meta: { page: 1, size: 20, total: 0, totalPages: 0 } } }),
    );
    const heldA = deferred();
    const releaseA = deferred();
    const heldB = deferred();
    const releaseB = deferred();
    const ranges: (string | null)[] = [];
    const oldError = "Lỗi kiểm tra khoảng A";
    const currentError = "Lỗi kiểm tra khoảng B";
    await page.route("**/api/v1/admin/audit-logs/integrity**", async (route) => {
      ranges.push(new URL(route.request().url()).searchParams.get("from"));
      if (ranges.length === 1) {
        heldA.resolve();
        await releaseA.promise;
        await route.fulfill(
          staleOutcome === "success"
            ? { json: { valid: false, checkedCount: 9, firstBrokenId: "99" } }
            : { status: 500, json: { message: oldError, hint: "Thử lại." } },
        );
      } else {
        heldB.resolve();
        await releaseB.promise;
        await route.fulfill(
          staleOutcome === "success"
            ? { status: 500, json: { message: currentError, hint: "Thử lại." } }
            : { json: { valid: true, checkedCount: 2, firstBrokenId: null } },
        );
      }
    });

    const from = page.getByLabel("Từ thời điểm");
    const filter = page.getByRole("button", { name: "Lọc nhật ký" });
    const check = page.getByRole("button", { name: "Kiểm tra toàn vẹn chuỗi" });
    const oldResult = page.getByText(/Phát hiện lỗi toàn vẹn tại bản ghi đầu tiên #99/);
    const currentResult = page.getByText("Chuỗi hợp lệ: đã kiểm tra 2 bản ghi.");
    const errorAlert = page.getByText("Không kiểm tra được chuỗi nhật ký", { exact: true });

    async function applyRange(value: string) {
      await from.fill(value);
      const loaded = page.waitForResponse((response) =>
        response.url().includes("/api/v1/admin/audit-logs?"),
      );
      await filter.click();
      await loaded;
      await expect(filter).not.toHaveAttribute("aria-busy", "true");
    }

    async function finishOldRequest() {
      const responseReceived = page.waitForResponse((response) =>
        response.url().includes("/api/v1/admin/audit-logs/integrity"),
      );
      releaseA.resolve();
      const response = await responseReceived;
      expect(response.status()).toBe(staleOutcome === "success" ? 200 : 500);
      await response.finished();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
    }

    try {
      await page.goto("/admin/audit-logs");
      await expect(page.getByText("Chưa có nhật ký phù hợp")).toBeVisible();
      await applyRange("2026-12-19T00:00");
      await check.click();
      await heldA.promise;
      await expect(check).toHaveAttribute("aria-busy", "true");

      await applyRange("2026-12-20T00:00");
      await expect(check).not.toHaveAttribute("aria-busy", "true");
      await check.click();
      await heldB.promise;
      expect(ranges[0]).toBeTruthy();
      expect(ranges[1]).toBeTruthy();
      expect(ranges[0]).not.toBe(ranges[1]);

      if (staleOutcome === "success") {
        await finishOldRequest();
        await expect(check).toHaveAttribute("aria-busy", "true");
        await expect(oldResult).toBeHidden();
        releaseB.resolve();
        await expect(page.getByText(currentError)).toBeVisible();
      } else {
        releaseB.resolve();
        await expect(currentResult).toBeVisible();
        await finishOldRequest();
        await expect(currentResult).toBeVisible();
        await expect(errorAlert).toBeHidden();
        await expect(page.getByText(oldError)).toBeHidden();
      }
      await expect(oldResult).toBeHidden();
      await expect(check).not.toHaveAttribute("aria-busy", "true");

      await applyRange("2026-12-21T00:00");
      await expect(currentResult).toBeHidden();
      await expect(errorAlert).toBeHidden();
      await expect(page.getByText(currentError)).toBeHidden();
    } finally {
      releaseA.resolve();
      releaseB.resolve();
    }
  });
}

for (const staleOutcome of ["success", "error"] as const) {
  test(`SC-39: bỏ API-127 cũ (${staleOutcome}) và thử lại đúng trang, bộ lọc đang yêu cầu`, async ({
    page,
  }) => {
    await devLogin(page);
    const held = deferred();
    const release = deferred();
    let failedPage2 = false;
    const requests: URL[] = [];
    await page.route("**/api/v1/admin/audit-logs?**", async (route) => {
      const url = new URL(route.request().url());
      requests.push(url);
      const action = url.searchParams.get("action");
      const currentPage = Number(url.searchParams.get("page"));
      if (action === "OLD") {
        held.resolve();
        await release.promise;
        await route.fulfill(
          staleOutcome === "error"
            ? { status: 500, json: { message: "Lỗi cũ", hint: "Thử lại" } }
            : { json: { data: [], meta: { page: 9, size: 20, total: 0, totalPages: 0 } } },
        );
        return;
      }
      if (action === "NEW" && currentPage === 2 && !failedPage2) {
        failedPage2 = true;
        await route.fulfill({ status: 500, json: { message: "Lỗi trang 2", hint: "Thử lại" } });
        return;
      }
      await route.fulfill({
        json: {
          data: [
            {
              id: String(currentPage),
              actorId: ADMIN_ID,
              actorRole: "ADMIN",
              action: action || "INITIAL",
              targetType: null,
              targetId: null,
              reason: null,
              beforeData: null,
              afterData: null,
              createdAt: "2026-12-20T01:00:00.000Z",
              prevHash: "0".repeat(64),
              rowHash: "a".repeat(64),
            },
          ],
          meta: { page: currentPage, size: 20, total: 40, totalPages: 2 },
        },
      });
    });
    try {
      await page.goto("/admin/audit-logs");
      await expect(
        page
          .getByRole("region", { name: "Nhật ký kiểm toán Đại học Đà Nẵng" })
          .getByText("INITIAL", { exact: true }),
      ).toBeVisible();
      const action = page.getByLabel("Mã hành động");
      const filter = page.getByRole("button", { name: "Lọc nhật ký" });
      await action.fill("OLD");
      await filter.click();
      await held.promise;
      await action.fill("NEW");
      // Gửi sự kiện form để dựng hai lượt tải chồng nhau dù nút đang ở trạng thái bận.
      await action.evaluate((input) =>
        input
          .closest("form")
          ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
      );
      await expect(
        page
          .getByRole("region", { name: "Nhật ký kiểm toán Đại học Đà Nẵng" })
          .getByText("NEW", { exact: true }),
      ).toBeVisible();
      const oldResponse = page.waitForResponse(
        (response) => new URL(response.url()).searchParams.get("action") === "OLD",
      );
      release.resolve();
      await (await oldResponse).finished();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await expect(page.getByText("Lỗi cũ")).toBeHidden();
      await expect(
        page
          .getByRole("region", { name: "Nhật ký kiểm toán Đại học Đà Nẵng" })
          .getByText("NEW", { exact: true }),
      ).toBeVisible();

      await page.getByRole("button", { name: "Trang sau" }).click();
      await expect(page.getByText("Lỗi trang 2")).toBeVisible();
      await page.getByRole("button", { name: "Thử lại" }).click();
      await expect.poll(() => requests.at(-1)?.searchParams.get("page")).toBe("2");
      expect(requests.at(-1)?.searchParams.get("action")).toBe("NEW");
      await expect(page.getByRole("button", { name: "Xem trước/sau bản ghi 2" })).toBeVisible();
    } finally {
      release.resolve();
    }
  });
}

test("SC-39: người không có vai trò ADMIN nhận 404", async ({ page }) => {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const login = await page.request.post("/api/v1/auth/dev-login", {
    data: { account: "btc", returnTo: "/" },
    headers: { origin },
  });
  expect(login.ok()).toBe(true);
  const response = await page.goto("/admin/audit-logs");
  expect(response?.status()).toBe(404);
});

test("SC-39: lần tải đầu hiển thị skeleton thay vì trạng thái rỗng", async ({ page }) => {
  await devLogin(page);
  const held = deferred();
  const release = deferred();
  await page.route("**/api/v1/admin/audit-logs?**", async (route) => {
    held.resolve();
    await release.promise;
    await route.fulfill({
      json: { data: [], meta: { page: 1, size: 20, total: 0, totalPages: 0 } },
    });
  });
  try {
    const response = await page.goto("/admin/audit-logs");
    const html = await response?.text();
    expect(html).toContain("Đang tải nội dung");
    expect(html).not.toContain("Chưa có nhật ký phù hợp");
    await held.promise;
    await expect(page.getByRole("status").filter({ hasText: "Đang tải nội dung" })).toBeVisible();
    await expect(page.getByText("Chưa có nhật ký phù hợp")).toBeHidden();
    release.resolve();
    await expect(page.getByText("Chưa có nhật ký phù hợp")).toBeVisible();
  } finally {
    release.resolve();
  }
});
