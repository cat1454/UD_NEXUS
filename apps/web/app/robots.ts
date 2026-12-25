import type { MetadataRoute } from "next";

import { readSiteUrl } from "@/lib/seo";

// Địa chỉ gốc chỉ có lúc chạy nên không dựng sẵn khi build.
export const dynamic = "force-dynamic";

/** Trang cần đăng nhập hoặc có mã riêng trong đường dẫn (lời mời) thì không cho máy tìm kiếm vào. */
const PRIVATE_PATHS = [
  "/admin",
  "/api/",
  "/connections",
  "/design-system",
  "/drop",
  "/home",
  "/invitations/",
  "/judge",
  "/lecturer",
  "/me",
  "/mentor",
  "/notifications",
  "/organizer",
  "/research",
  "/saved-connections",
  "/teams",
];

export default function robots(): MetadataRoute.Robots {
  const siteUrl = readSiteUrl();
  return {
    rules: { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
    ...(siteUrl === undefined ? {} : { sitemap: new URL("/sitemap.xml", siteUrl).href }),
  };
}
