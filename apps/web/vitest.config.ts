import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": import.meta.dirname },
  },
  test: {
    include: ["{app,lib}/**/*.test.ts"],
    // Test cần PostgreSQL chạy riêng bằng `pnpm test:integration`.
    exclude: ["**/*.integration.test.ts", "**/node_modules/**"],
  },
});
