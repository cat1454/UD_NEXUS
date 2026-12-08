import { defineConfig } from "vitest/config";

// Test đơn vị: không cần CSDL. Test tích hợp (*.integration.test.ts) chạy riêng bằng
// `pnpm --filter @ud-nexus/db test:integration` với vitest.integration.config.ts.
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    exclude: ["src/**/*.integration.test.ts"],
  },
});
