import { existsSync } from "node:fs";

import { defineConfig } from "vitest/config";

// Test tích hợp cần cả PostgreSQL và Redis (Phiên ghép đội, T-068); CI chạy ở job db-migrate.
// Nạp .env ở gốc repo khi chạy trên máy cá nhân; ở CI DATABASE_URL và REDIS_URL đặt sẵn.
const rootEnv = new URL("../../.env", import.meta.url);
if (process.env.DATABASE_URL === undefined && existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

export default defineConfig({
  test: {
    include: ["src/**/*.integration.test.ts"],
    exclude: ["src/*.integration.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
