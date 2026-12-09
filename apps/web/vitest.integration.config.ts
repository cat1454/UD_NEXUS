import { existsSync } from "node:fs";

import { defineConfig } from "vitest/config";

// Test tích hợp của Web chạy trên PostgreSQL thật (schema tạm, xem @ud-nexus/db/testing).
// Nạp .env ở gốc repo khi chạy trên máy cá nhân; ở CI biến DATABASE_URL đặt sẵn trong môi trường.
const rootEnv = new URL("../../.env", import.meta.url);
if (process.env.DATABASE_URL === undefined && existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

export default defineConfig({
  resolve: {
    alias: { "@": import.meta.dirname },
  },
  test: {
    include: ["{app,lib}/**/*.integration.test.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
