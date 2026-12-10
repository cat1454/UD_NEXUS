import { defineConfig, devices } from "@playwright/test";

// E2E và kiểm tiếp cận (axe) cho Web. Chạy: `pnpm --filter @ud-nexus/web build` rồi
// `pnpm --filter @ud-nexus/web test:e2e`. Máy đã có Chrome thì đặt PW_CHROMIUM_CHANNEL=chrome để khỏi tải
// trình duyệt; nếu không, chạy `pnpm --filter @ud-nexus/web exec playwright install chromium` một lần.
const PORT = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;
const channel = process.env.PW_CHROMIUM_CHANNEL;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  reporter: process.env.CI === undefined ? "list" : "github",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    {
      // Khung sinh viên (design-system.md §1): điện thoại cảm ứng (pointer: coarse).
      name: "mobile-375",
      use: {
        ...devices["Desktop Chrome"],
        channel,
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      // Máy tính bảng xoay ngang: rộng hơn 768 px nhưng vẫn bấm bằng ngón tay.
      name: "tablet-1024-touch",
      use: {
        ...devices["Desktop Chrome"],
        channel,
        viewport: { width: 1024, height: 768 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      // Khung BTC, Giám khảo, Admin.
      name: "desktop-1280",
      use: { ...devices["Desktop Chrome"], channel, viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer:
    process.env.E2E_BASE_URL === undefined
      ? {
          command: `pnpm exec next start --port ${PORT}`,
          url: baseURL,
          reuseExistingServer: process.env.CI === undefined,
          timeout: 60_000,
        }
      : undefined,
});
