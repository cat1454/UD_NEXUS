import { defineConfig, devices } from "@playwright/test";

// E2E và kiểm tra tiếp cận (axe) cho Web (T-043). Chạy từ gốc repo: `pnpm test:e2e`.
// Lần đầu cài trình duyệt: `pnpm --filter @ud-nexus/web --fail-if-no-match exec playwright install chromium`.
//
// Playwright tự chạy Web bằng bản build production standalone trên cổng riêng, không dùng
// `next dev`: Next 16 khóa thư mục khi `next dev` chạy nên sẽ đụng `pnpm dev` đang mở, còn dev
// server biên dịch theo yêu cầu và chèn công cụ dev vào trang mà axe sẽ quét theo.
//   - Máy cá nhân: build lại qua Turbo trước mỗi lần chạy (Turbo sinh Prisma Client theo
//     `^db:generate`), để không test nhầm bản build cũ.
//   - CI: mỗi shard đã build Web bằng Turbo trước bước E2E, nên chỉ chạy standalone server.
// Trang chủ không đọc CSDL, Redis hay OAuth. E2E nghiệp vụ sau này (T-081, T-119) phải dùng
// CSDL/Redis thử nghiệm riêng và đăng nhập giả lập (T-014), không gọi Google thật.
const isCI = process.env.CI === "true" || process.env.CI === "1";
const port = Number(process.env.E2E_PORT ?? 3100);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("E2E_PORT must be an integer between 1 and 65535");
}
const baseURL = `http://127.0.0.1:${port}`;
const startCommand = "node e2e/start-server.mjs";

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  fullyParallel: true,
  workers: isCI ? 2 : undefined,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  // Terminal + HTML (apps/web/playwright-report). Trên CI thêm chú thích lỗi ngay trong PR.
  reporter: [
    ...(isCI ? [["github"] as const] : []),
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
  ],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    {
      // Khung desktop cho BTC, Giám khảo, Cố vấn, Admin (design-system.md §1).
      name: "chromium-desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      // Khung mobile cho Khách và Sinh viên (design-system.md §1).
      name: "chromium-mobile",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true,
      },
    },
    {
      // Máy tính bảng xoay ngang (T-037): rộng hơn 768 px nhưng vẫn bấm bằng ngón tay
      // (pointer: coarse), nên vùng bấm vẫn phải ≥ 44 px.
      name: "chromium-tablet-touch",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1024, height: 768 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    env: {
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      OTP_HMAC_SECRET: "playwright-only-not-for-deployment",
      // Khóa công khai chỉ để hiện phần Web Push (T-130); khóa riêng tương ứng không được lưu ở đâu.
      VAPID_PUBLIC_KEY:
        "BKJc8d-pyNjPK-HK0wEZXoPm38mhD6wf3MeW-Porui6lFrrEaOnzHNj8R1EdxvXt6ELZB6BYMOVe9vkNhOcMn34",
    },
    command: isCI
      ? startCommand
      : `turbo run build --filter=@ud-nexus/web --output-logs=errors-only && ${startCommand}`,
    url: baseURL,
    // Không dùng lại server đang giữ cổng: không chắc đó là đúng bản Web cần kiểm thử.
    reuseExistingServer: false,
    timeout: isCI ? 60_000 : 240_000,
    // In log build và server để thấy nguyên nhân khi Web không khởi động được.
    stdout: "pipe",
    stderr: "pipe",
  },
});
