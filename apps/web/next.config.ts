import { existsSync } from "node:fs";
import path from "node:path";

import type { NextConfig } from "next";

import { buildSecurityHeaders } from "./lib/security/headers";

const repoRoot = path.join(import.meta.dirname, "../..");

// Next chỉ tự nạp .env trong apps/web. Nạp thêm .env ở gốc repo cho `pnpm dev`/`pnpm build`
// (T-009). Biến đã có trong shell hoặc apps/web/.env* được giữ nguyên, không bị ghi đè.
// Image Docker không có .env (bị .dockerignore loại), cấu hình chạy lấy từ docker-compose.yml.
const rootEnvFile = path.join(repoRoot, ".env");
if (existsSync(rootEnvFile)) process.loadEnvFile(rootEnvFile);

const nextConfig: NextConfig = {
  // Gói nội bộ xuất mã nguồn TS, Next cần biên dịch cùng ứng dụng.
  transpilePackages: [
    "@ud-nexus/core",
    "@ud-nexus/db",
    "@ud-nexus/link-check",
    "@ud-nexus/mailer",
    "@ud-nexus/object-storage",
    "@ud-nexus/results-publisher",
  ],
  poweredByHeader: false,
  typedRoutes: true,
  // Bản build tự chứa cho image Docker (T-009). Gốc truy vết là gốc monorepo để
  // chép đủ gói nội bộ và node_modules mà app dùng.
  output: "standalone",
  outputFileTracingRoot: repoRoot,
  // ExcelJS kéo theo unzipper có nhánh S3 tùy chọn mà Turbopack không phân giải được (T-091);
  // nạp từ node_modules lúc chạy thì nhánh đó không bao giờ được gọi.
  serverExternalPackages: ["exceljs"],
  // CSP, HSTS, nosniff, Referrer-Policy, frame-ancestors trên mọi phản hồi (T-049).
  headers: () =>
    Promise.resolve(
      buildSecurityHeaders({
        isDev: process.env.NODE_ENV === "development",
        realtimeUrl: process.env.NEXT_PUBLIC_REALTIME_URL,
      }),
    ),
};

export default nextConfig;
