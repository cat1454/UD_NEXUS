import { defineConfig } from "vitest/config";

export default defineConfig({
  // tsconfig của Next đặt jsx: preserve; test component (renderToStaticMarkup) cần biên dịch JSX.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: { "@": import.meta.dirname },
  },
  test: {
    setupFiles: ["./vitest.setup.ts"],
    include: ["{app,lib,components}/**/*.test.{ts,tsx}"],
    // Test cần PostgreSQL chạy riêng bằng `pnpm test:integration`.
    exclude: ["**/*.integration.test.ts", "**/node_modules/**"],
  },
});
