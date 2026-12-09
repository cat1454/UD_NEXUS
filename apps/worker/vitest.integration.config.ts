import { existsSync } from "node:fs";

import { defineConfig } from "vitest/config";

// Nạp .env ở gốc repo khi chạy trên máy cá nhân; ở CI biến REDIS_URL đặt sẵn trong môi trường.
const rootEnv = new URL("../../.env", import.meta.url);
if (process.env.REDIS_URL === undefined && existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

export default defineConfig({
  test: {
    include: ["src/**/*.integration.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
