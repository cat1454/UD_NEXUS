import { existsSync } from "node:fs";

import { defineConfig } from "vitest/config";

// Nạp .env ở gốc repo khi chạy trên máy cá nhân; ở CI biến DATABASE_URL đặt sẵn trong môi trường.
const rootEnv = new URL("../../.env", import.meta.url);
if (process.env.DATABASE_URL === undefined && existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

export default defineConfig({
  test: {
    include: ["src/**/*.integration.test.ts"],
    // Mỗi tệp tự tạo schema PostgreSQL riêng; chạy tuần tự để log migration dễ đọc.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
