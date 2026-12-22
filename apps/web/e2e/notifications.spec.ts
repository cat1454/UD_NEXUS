import { expect, test, type Page } from "@playwright/test";
import { existsSync } from "node:fs";
import { getPrisma } from "../lib/db";
import { expectNoWcagViolations } from "./axe";

if (!process.env.DATABASE_URL && existsSync("../../.env")) process.loadEnvFile("../../.env");

type DemoAccount = "sv-dut" | "sv-bi-khoa" | "btc";

async function devLogin(page: Page, account: DemoAccount): Promise<void> {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const response = await page.request.post("/api/v1/auth/dev-login", {
    data: { account, returnTo: "/notifications" },
    headers: { origin },
  });
  expect(response.ok(), `dev-login cho ${account} phải thành công`).toBe(true);
}

async function createNotices(accountKey: string, count: number) {
  const prisma = getPrisma();
  const user = await prisma.user.findFirstOrThrow({
    where: { providerSubject: `seed:${accountKey}` },
    select: { id: true },
  });
  const notices = await Promise.all(
    Array.from({ length: count }, (_, index) =>
      prisma.notification.create({
        data: {
          userId: user.id,
          eventType: "DEADLINE_24H",
          channel: "IN_APP",
          title: `E2E T-110 thông báo ${Date.now()}-${index}`,
          body: `Nội dung kiểm thử ${index}`,
          linkPath: "/competitions",
          createdAt: new Date(Date.now() + index),
        },
      }),
    ),
  );
  return notices.map(({ id }) => id);
}

async function cleanNotices(ids: string[]): Promise<void> {
  if (ids.length) await getPrisma().notification.deleteMany({ where: { id: { in: ids } } });
}

async function expectNoOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
}

test.describe("T-110 · SC-19 Trung tâm thông báo", () => {
  test.describe.configure({ mode: "serial" });

  test("khách được chuyển tới đăng nhập với đường dẫn quay lại", async ({ context, page }) => {
    await context.clearCookies();
    await page.goto("/notifications");
    await expect(page).toHaveURL(/\/login\?returnTo=(%2F|\/)notifications/, { timeout: 15_000 });
  });

  test("đồng bộ chính xác khi hai thao tác đọc trả về ngược thứ tự", async ({ page }, info) => {
    test.setTimeout(60_000);
    test.skip(info.project.name !== "chromium-desktop", "Tài khoản demo dùng chung trong E2E.");
    await devLogin(page, "sv-dut");
    const ids = await createNotices("sv-dut", 2);
    try {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto("/notifications");
      const main = page.getByRole("main");
      const listRegion = main.getByRole("region", { name: "Danh sách thông báo" });
      await listRegion.getByRole("button", { name: "Chưa đọc" }).click();
      const createdNotices = listRegion
        .getByRole("listitem")
        .filter({ hasText: "E2E T-110 thông báo" });
      await expect(createdNotices).toHaveCount(2);
      // Giữ phản hồi đầu tới khi phản hồi thứ hai đã trả xong: thứ tự ngược không phụ thuộc tốc độ máy.
      let markSecondFulfilled = () => {};
      const secondFulfilled = new Promise<void>((resolve) => {
        markSecondFulfilled = resolve;
      });
      let requestCount = 0;
      await page.route("**/api/v1/notifications/read", async (route) => {
        requestCount += 1;
        const isFirst = requestCount === 1;
        const response = await route.fetch();
        if (isFirst) await secondFulfilled;
        await route.fulfill({ response });
        if (!isFirst) markSecondFulfilled();
      });
      const buttons = createdNotices.getByRole("button", { name: "Đánh dấu đã đọc" });
      await buttons.nth(0).click();
      await buttons.nth(1).click();
      await expect(listRegion.getByText("Bạn đã xem hết thông báo")).toBeVisible();
      const headerNotificationLink = page.locator('header a[href="/notifications"]:visible');
      await expect(headerNotificationLink).toHaveAccessibleName("Thông báo");
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(headerNotificationLink).toHaveAccessibleName("Thông báo");
    } finally {
      await cleanNotices(ids);
    }
  });

  for (const changePage of [false, true]) {
    test(`giữ đúng ${changePage ? "trang" : "bộ lọc"} khi phản hồi đọc đến muộn`, async ({
      page,
    }, info) => {
      test.skip(info.project.name !== "chromium-desktop", "Tài khoản demo dùng chung trong E2E.");
      await devLogin(page, "sv-dut");
      const ids = await createNotices("sv-dut", changePage ? 12 : 2);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        await page.goto("/notifications");
        const region = page.getByRole("region", { name: "Danh sách thông báo" });
        await region.getByRole("button", { name: "Chưa đọc" }).click();
        const rows = region.getByRole("listitem");
        await expect(rows).toHaveCount(changePage ? 10 : 2);
        await page.route("**/api/v1/notifications/read", async (route) => {
          await gate;
          await route.continue();
        });
        const pending = page.waitForRequest("**/api/v1/notifications/read");
        await rows.first().getByRole("button", { name: "Đánh dấu đã đọc" }).click();
        await pending;
        const target = region.getByRole("button", {
          name: changePage ? "Trang sau" : "Tất cả",
          exact: true,
        });
        await target.click();
        if (changePage) await expect(region.getByText("Trang 2 / 2")).toBeVisible();
        else await expect(target).toHaveAttribute("aria-pressed", "true");
        await expect(rows).toHaveCount(2);
        release();
        await expect(page.locator('header a[href="/notifications"]:visible')).toHaveAccessibleName(
          new RegExp(`${changePage ? 11 : 1} chưa đọc`),
        );
        await expect(rows).toHaveCount(changePage ? 1 : 2);
        if (changePage) await expect(region.getByText("Trang 2 / 2")).toBeVisible();
        else await expect(rows.getByRole("button", { name: "Đánh dấu đã đọc" })).toHaveCount(1);
      } finally {
        release();
        await cleanNotices(ids);
      }
    });
  }

  test("GET đồng bộ cũ không thay thế bộ lọc mới", async ({ page }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "Tài khoản demo dùng chung trong E2E.");
    await devLogin(page, "sv-dut");
    const ids = await createNotices("sv-dut", 2);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await page.goto("/notifications");
      const region = page.getByRole("region", { name: "Danh sách thông báo" });
      await region.getByRole("button", { name: "Chưa đọc" }).click();
      const rows = region.getByRole("listitem");
      await expect(rows).toHaveCount(2);
      const url = "**/api/v1/notifications?unreadOnly=true&page=1&size=10";
      let finish!: () => void;
      const finished = new Promise<void>((resolve) => {
        finish = resolve;
      });
      await page.route(url, async (route) => {
        const response = await route.fetch();
        await gate;
        await route.fulfill({ response });
        finish();
      });
      const pending = page.waitForRequest(url);
      await rows.first().getByRole("button", { name: "Đánh dấu đã đọc" }).click();
      await pending;
      await region.getByRole("button", { name: "Tất cả", exact: true }).click();
      await expect(rows.getByRole("button", { name: "Đánh dấu đã đọc" })).toHaveCount(1);
      release();
      await finished;
      await expect(rows).toHaveCount(2);
      await expect(region.getByText("Đã đọc", { exact: true })).toBeVisible();
    } finally {
      release();
      await cleanNotices(ids);
    }
  });

  test("phản hồi badge ban đầu không ghi đè số 0 sau khi đọc mục cuối", async ({ page }, info) => {
    test.setTimeout(60_000);
    test.skip(info.project.name !== "chromium-desktop", "Tài khoản demo dùng chung trong E2E.");
    await devLogin(page, "sv-dut");
    const ids = await createNotices("sv-dut", 1);
    let releaseInitialResponse: (() => void) | undefined;
    try {
      await page.route("**/api/v1/notifications?unreadOnly=true&page=1&size=1", async (route) => {
        const response = await route.fetch();
        await new Promise<void>((resolve) => {
          releaseInitialResponse = resolve;
        });
        await route.fulfill({ response });
      });
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto("/notifications");
      const region = page.getByRole("main").getByRole("region", { name: "Danh sách thông báo" });
      await region.getByRole("button", { name: "Chưa đọc" }).click();
      const notice = region.getByRole("listitem").filter({ hasText: "E2E T-110 thông báo" });
      await expect(notice).toHaveCount(1);
      const mobileBadge = page.getByRole("banner").getByRole("link", { name: /Thông báo/ });
      await notice.getByRole("button", { name: "Đánh dấu đã đọc" }).click();
      await expect(mobileBadge).toHaveAttribute("aria-label", "Thông báo");
      releaseInitialResponse?.();
      await expect(mobileBadge).toHaveAttribute("aria-label", "Thông báo");
      await page.setViewportSize({ width: 1280, height: 800 });
      const desktopBadge = page.locator('header a[href="/notifications"]:visible');
      await expect(desktopBadge).toHaveAccessibleName("Thông báo");
    } finally {
      releaseInitialResponse?.();
      await cleanNotices(ids);
    }
  });

  test("đọc một trong 11 mục ở trang đầu sẽ nạp bù 10 mục và ẩn phân trang", async ({
    page,
  }, info) => {
    test.setTimeout(60_000);
    test.skip(info.project.name !== "chromium-desktop", "Tài khoản demo dùng chung trong E2E.");
    await devLogin(page, "sv-dut");
    const ids = await createNotices("sv-dut", 11);
    try {
      await page.goto("/notifications");
      const listRegion = page
        .getByRole("main")
        .getByRole("region", { name: "Danh sách thông báo" });
      await listRegion.getByRole("button", { name: "Chưa đọc" }).click();
      await expect(listRegion.getByRole("listitem")).toHaveCount(10);
      await listRegion
        .getByRole("listitem")
        .first()
        .getByRole("button", { name: "Đánh dấu đã đọc" })
        .click();
      await expect(listRegion.getByRole("listitem")).toHaveCount(10);
      await expect(listRegion.getByText("Trang 1 / 1")).toHaveCount(0);
      await expect(listRegion.getByRole("button", { name: "Trang trước" })).toHaveCount(0);
      await expect(listRegion.getByRole("button", { name: "Trang sau" })).toHaveCount(0);
    } finally {
      await cleanNotices(ids);
    }
  });

  test("STUDENT xem, lọc, đánh dấu đọc, cập nhật badge và quản lý cài đặt", async ({
    page,
  }, info) => {
    test.setTimeout(60_000);
    test.skip(info.project.name !== "chromium-desktop", "Tài khoản demo dùng chung trong E2E.");
    await devLogin(page, "sv-dut");
    const beforeResponse = await page.request.get(
      "/api/v1/notifications?unreadOnly=true&page=1&size=1",
    );
    const beforeBody = (await beforeResponse.json()) as { unreadCount: number };
    const ids = await createNotices("sv-dut", 11);
    try {
      await page.goto("/notifications");
      const main = page.getByRole("main");
      const listRegion = main.getByRole("region", { name: "Danh sách thông báo" });
      const notificationsTab = main.getByRole("tab", { name: /Thông báo/ });
      await expect(notificationsTab).toHaveAttribute("aria-selected", "true");
      await expect(notificationsTab).toHaveClass(/aria-selected:bg-primary-subtle/);
      await expect(listRegion.getByRole("button", { name: "Tất cả", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(listRegion.getByText(/E2E T-110 thông báo/).first()).toBeVisible();
      await page.setViewportSize({ width: 375, height: 812 });
      const badgeLink = page.getByRole("banner").getByRole("link", { name: /Thông báo/ });
      await expect(badgeLink).toHaveAttribute(
        "aria-label",
        new RegExp(`${beforeBody.unreadCount + 11} chưa đọc`),
      );
      const unreadTab = listRegion.getByRole("button", { name: "Chưa đọc" });
      await unreadTab.click();
      const nextPage = listRegion.getByRole("button", { name: "Trang sau" });
      await nextPage.click();
      await expect(listRegion.getByText("Trang 2 / 2")).toBeVisible();
      const lastNotice = listRegion.getByRole("listitem").first();
      const markLastButton = lastNotice.getByRole("button", { name: "Đánh dấu đã đọc" });
      let markRequests = 0;
      await page.route("**/api/v1/notifications/read", async (route) => {
        markRequests += 1;
        await new Promise((resolve) => setTimeout(resolve, 150));
        await route.continue();
      });
      await markLastButton.click();
      await expect(markLastButton).toBeDisabled();
      await markLastButton.dispatchEvent("click");
      await expect(listRegion.getByText("Trang trước")).toHaveCount(0);
      expect(markRequests).toBe(1);
      await expect(badgeLink).toHaveAttribute(
        "aria-label",
        new RegExp(`${beforeBody.unreadCount + 10} chưa đọc`),
      );
      const firstNotice = listRegion.getByRole("listitem").first();
      await firstNotice.getByRole("button", { name: "Đánh dấu đã đọc" }).click();
      await expect(listRegion.getByRole("listitem")).toHaveCount(9);

      await listRegion.getByRole("button", { name: "Tất cả", exact: true }).click();
      await main.getByRole("button", { name: "Đánh dấu tất cả đã đọc" }).click();
      await expect(listRegion.getByRole("listitem")).toHaveCount(10);
      await expect(listRegion.getByText("Trang 1 / 2")).toBeVisible();
      await expect(listRegion.getByText("Đã đọc").first()).toBeVisible();
      await expect(badgeLink).toHaveAttribute("aria-label", "Thông báo");
      const markAllButton = main.getByRole("button", { name: "Đánh dấu tất cả đã đọc" });
      await expect(markAllButton).toBeDisabled();
      await expect(markAllButton).toHaveAttribute("title", "Không có thông báo chưa đọc");
      await expect(main.getByText("Không có thông báo chưa đọc.")).toHaveCount(0);

      const settingsTab = main.getByRole("tab", { name: "Cài đặt kênh nhận" });
      await settingsTab.click();
      await expect(settingsTab).toHaveAttribute("aria-selected", "true");
      await expect(main.getByRole("tab", { name: /Thông báo/ })).toHaveAttribute(
        "aria-selected",
        "false",
      );
      await expect(main.getByRole("button", { name: "Tất cả", exact: true })).toHaveCount(0);
      await expect(main.getByRole("button", { name: "Chưa đọc", exact: true })).toHaveCount(0);
      await expect(main.getByRole("button", { name: "Đánh dấu tất cả đã đọc" })).toHaveCount(0);
      const settings = main.getByRole("region", { name: "Cài đặt kênh nhận" });
      await expect(
        settings.getByText(/Mở trang này bằng Safari.*Thêm vào Màn hình chính/),
      ).toBeVisible();
      for (const label of [
        "Nhắc phiên ghép đội",
        "Đối tác chấp thuận",
        "Hạn nộp",
        "Công bố kết quả",
      ]) {
        await expect(settings.getByRole("heading", { name: label })).toBeVisible();
      }
      const email = settings.getByRole("switch").first();
      const before = await email.isChecked();
      let failPreferenceWrite = true;
      await page.route("**/api/v1/me/notification-preferences", async (route) => {
        if (route.request().method() === "PUT" && failPreferenceWrite) {
          failPreferenceWrite = false;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ message: "Không lưu được tùy chọn" }),
          });
          return;
        }
        await route.continue();
      });
      const failedPreferenceWrite = page.waitForResponse(
        (response) =>
          response.request().method() === "PUT" &&
          response.url().includes("/api/v1/me/notification-preferences"),
      );
      await email.click();
      expect((await failedPreferenceWrite).status()).toBe(500);
      await expect(email).toBeChecked({ checked: before });
      await expect(
        page.getByRole("alert").filter({ hasText: "Không lưu được tùy chọn" }),
      ).toBeVisible();
      await email.click();
      await expect(email).toBeChecked({ checked: !before });
      await email.click();
      await expect(email).toBeChecked({ checked: before });

      for (const width of [320, 375, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        await expectNoOverflow(page);
      }
      await expectNoWcagViolations(page, info);
    } finally {
      await cleanNotices(ids);
    }
  });

  test("STAFF xem thông báo và đủ nhóm sự kiện theo vai trò", async ({ page }, info) => {
    test.skip(info.project.name !== "chromium-desktop", "Tài khoản demo dùng chung trong E2E.");
    await devLogin(page, "btc");
    const ids = await createNotices("btc", 1);
    try {
      await page.goto("/notifications");
      const main = page.getByRole("main");
      await expect(main.getByRole("region", { name: "Danh sách thông báo" })).toContainText(
        "E2E T-110 thông báo",
      );
      await main.getByRole("tab", { name: "Cài đặt kênh nhận" }).click();
      const settings = main.getByRole("region", { name: "Cài đặt kênh nhận" });
      await expect(settings.getByRole("heading", { name: "Sự kiện theo vai trò" })).toBeVisible();
      await expect(settings.getByRole("article")).toHaveCount(5);
      await expectNoWcagViolations(page, info);
    } finally {
      await cleanNotices(ids);
    }
  });

  test("SUSPENDED chỉ thấy khung khóa, không tải hoặc hiện chức năng thông báo", async ({
    page,
  }) => {
    await devLogin(page, "sv-bi-khoa");
    let notificationGets = 0;
    let preferenceGets = 0;
    await page.route("**/api/v1/notifications?*", async (route) => {
      notificationGets += 1;
      await route.continue();
    });
    await page.route("**/api/v1/me/notification-preferences", async (route) => {
      if (route.request().method() === "GET") preferenceGets += 1;
      await route.continue();
    });

    try {
      await page.goto("/notifications");
      const main = page.getByRole("main");
      const locked = main.getByRole("status");
      await expect(locked).toContainText("Tài khoản đang bị khóa");
      await expect(locked).toContainText("gửi khiếu nại");
      await expect(main.getByRole("status")).toHaveCount(1);
      await expect(main.getByRole("tab")).toHaveCount(0);
      await expect(
        main.getByRole("button", { name: /Tất cả|Chưa đọc|Đánh dấu tất cả đã đọc|Thử lại/ }),
      ).toHaveCount(0);
      await expect(main.getByRole("region")).toHaveCount(0);
      expect(notificationGets).toBe(0);
      expect(preferenceGets).toBe(0);
    } finally {
      // Không có request cần giải phóng: tài khoản khóa không tải API thông báo.
    }
  });

  test("API lỗi hiện đủ chi tiết và thử lại, danh sách rỗng có trạng thái hoàn tất", async ({
    page,
  }) => {
    await devLogin(page, "sv-dut");
    let failOnce = true;
    await page.route("**/api/v1/notifications?*size=10*", async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({
            message: "Không tải được thông báo",
            hint: "Hãy thử lại sau",
            correlationId: "e2e-correlation-110",
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [],
          meta: { total: 0, page: 1, size: 10, totalPages: 0 },
          unreadCount: 0,
        }),
      });
    });
    await page.goto("/notifications");
    const main = page.getByRole("main");
    const errorRegion = main.getByRole("alert");
    await expect(errorRegion).toContainText("Không tải được thông báo");
    await expect(errorRegion).toContainText("Hãy thử lại sau");
    await expect(errorRegion).toContainText("e2e-correlation-110");
    await errorRegion.getByRole("button", { name: "Thử lại" }).click();
    await expect(main.getByRole("region", { name: "Danh sách thông báo" })).toContainText(
      "Bạn đã xem hết thông báo",
    );
  });
});
