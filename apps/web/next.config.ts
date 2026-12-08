import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Gói nội bộ xuất mã nguồn TS, Next cần biên dịch cùng ứng dụng.
  transpilePackages: ["@ud-nexus/core"],
  poweredByHeader: false,
  typedRoutes: true,
};

export default nextConfig;
