// T-130: service worker và bật/tắt Web Push trên SC-19. Trình duyệt test không nối được tới dịch vụ
// push thật nên chỉ thay bước xin endpoint; service worker, API-75, API-76 và CSDL là thật.
import { expect, test, type Page } from "@playwright/test";
import { existsSync } from "node:fs";

import { getPrisma } from "../lib/db";
import { expectNoWcagViolations } from "./axe";

if (!process.env.DATABASE_URL && existsSync("../../.env")) process.loadEnvFile("../../.env");

const ENDPOINT = `https://fcm.googleapis.com/fcm/send/e2e-t130-${Date.now()}`;

async function demoUserId(): Promise<string> {
  const user = await getPrisma().user.findFirstOrThrow({
    where: { providerSubject: "seed:sv-xac-minh-thu-cong" },
    select: { id: true },
  });
  return user.id;
}

async function cleanUp(): Promise<void> {
  const userId = await demoUserId();
  await getPrisma().pushSubscription.deleteMany({ where: { userId } });
  await getPrisma().notificationPreference.deleteMany({ where: { userId } });
}

async function login(page: Page): Promise<void> {
  await page.goto("/");
  const response = await page.request.post("/api/v1/auth/dev-login", {
    data: { account: "sv-xac-minh-thu-cong", returnTo: "/notifications" },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(response.ok()).toBe(true);
}

/** Thay phần xin endpoint của dịch vụ push; giữ trạng thái qua lần tải lại trang như trình duyệt thật. */
async function stubPushService(page: Page): Promise<void> {
  await page.addInitScript((endpoint) => {
    const KEY = "e2e-push-key";
    const make = (key: ArrayBuffer) => ({
      endpoint,
      options: { applicationServerKey: key },
      toJSON: () => ({
        endpoint,
        expirationTime: null,
        keys: { p256dh: `B${"a".repeat(86)}`, auth: "a".repeat(22) },
      }),
      unsubscribe: () => {
        localStorage.removeItem(KEY);
        return Promise.resolve(true);
      },
    });
    Object.assign(PushManager.prototype, {
      subscribe: ({ applicationServerKey }: { applicationServerKey: Uint8Array<ArrayBuffer> }) => {
        localStorage.setItem(KEY, JSON.stringify([...applicationServerKey]));
        return Promise.resolve(make(applicationServerKey.buffer));
      },
      getSubscription: () => {
        const saved = localStorage.getItem(KEY);
        return Promise.resolve(
          saved ? make(new Uint8Array(JSON.parse(saved) as number[]).buffer) : null,
        );
      },
    });
  }, ENDPOINT);
}

// Bản headless rút gọn luôn báo quyền thông báo là "denied"; cần Chromium đầy đủ.
test.use({ channel: "chromium" });

test.describe("T-130 · Web Push trên SC-19", () => {
  test("bật, nhận thông báo, tải lại, tắt và đăng xuất", async ({ page, context }, info) => {
    test.setTimeout(120_000);
    test.skip(info.project.name !== "chromium-desktop", "Tài khoản demo dùng chung trong E2E.");
    const prisma = getPrisma();
    const userId = await demoUserId();
    const devices = () => prisma.pushSubscription.count({ where: { userId } });
    await cleanUp();
    await context.grantPermissions(["notifications"]);
    await stubPushService(page);
    try {
      await login(page);
      await page.goto("/notifications");
      const main = page.getByRole("main");
      await main.getByRole("tab", { name: "Cài đặt kênh nhận" }).click();
      const card = main.getByRole("region", { name: "Thông báo trên thiết bị này" });
      const pushSwitches = main.getByRole("switch", { name: "Thông báo trên thiết bị" });
      await expect(pushSwitches).toHaveCount(4);
      await expect(pushSwitches.first()).not.toBeChecked();

      await card.getByRole("button", { name: "Bật thông báo" }).click();
      await expect(card.getByText("Thiết bị này đang nhận thông báo.")).toBeVisible();
      for (const item of await pushSwitches.all()) await expect(item).toBeChecked();
      await expect
        .poll(() =>
          prisma.notificationPreference.count({
            where: { userId, channel: "WEB_PUSH", enabled: true },
          }),
        )
        .toBe(4);
      expect(await devices()).toBe(1);

      // Đẩy một gói vào service worker thật qua DevTools và đọc thông báo nó hiện.
      const cdp = await context.newCDPSession(page);
      const registrationId = await new Promise<string>((resolve) => {
        cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
          const id = registrations[0]?.registrationId;
          if (id !== undefined) resolve(id);
        });
        void cdp.send("ServiceWorker.enable");
      });
      await cdp.send("ServiceWorker.deliverPushMessage", {
        origin: new URL(page.url()).origin,
        registrationId,
        data: JSON.stringify({ title: "Đã có kết quả", body: "Xem", linkPath: "/drop", tag: "t" }),
      });
      await expect
        .poll(() =>
          page.evaluate(async () => {
            const registration = await navigator.serviceWorker.ready;
            const shown = await registration.getNotifications();
            return shown.map((item) => ({ title: item.title, data: item.data as unknown }));
          }),
        )
        .toEqual([{ title: "Đã có kết quả", data: { url: `${new URL(page.url()).origin}/drop` } }]);
      expect(await page.evaluate(() => caches.keys())).toEqual([]);

      for (const width of [320, 375, 1024, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
      }
      await expectNoWcagViolations(page, info);

      await page.reload();
      await main.getByRole("tab", { name: "Cài đặt kênh nhận" }).click();
      await card.getByRole("button", { name: "Tắt thông báo" }).click();
      await expect(card.getByText("Thiết bị này chưa nhận thông báo.")).toBeVisible();
      await expect.poll(devices).toBe(0);

      // Đăng xuất phải gỡ thiết bị, để người dùng sau không nhận thông báo của tài khoản cũ.
      await card.getByRole("button", { name: "Bật thông báo" }).click();
      await expect.poll(devices).toBe(1);
      await page
        .getByRole("banner")
        .getByRole("button", { name: /^Tài khoản/ })
        .click();
      await page.getByRole("button", { name: "Đăng xuất" }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect.poll(devices).toBe(0);
    } finally {
      await cleanUp();
    }
  });
});
