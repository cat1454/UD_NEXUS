import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Test tích hợp cần Redis thật, chạy riêng bằng `pnpm test:integration`.
    exclude: ["src/**/*.integration.test.ts"],
  },
});
