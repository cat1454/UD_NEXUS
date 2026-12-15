import { existsSync } from "node:fs";

import { defineConfig } from "vitest/config";

// Nạp .env ở gốc repo khi chạy trên máy cá nhân; ở CI DATABASE_URL và REDIS_URL đặt sẵn trong môi trường.
const rootEnv = new URL("../../.env", import.meta.url);
if (process.env.DATABASE_URL === undefined && existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

export default defineConfig({
  test: {
    include: ["src/**/*.integration.test.ts"],
    // Các tệp dùng chung một Redis, mà Redis adapter phát qua kênh chung: chạy song song thì máy chủ
    // của tệp này nghe và trả lời yêu cầu của tệp kia.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
