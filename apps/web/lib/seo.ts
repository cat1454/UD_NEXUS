import { readOrigin } from "@ud-nexus/core";
import type { Metadata } from "next";

/** Địa chỉ gốc của trang, đọc lúc chạy vì cùng một bản build dùng cho staging và production. */
export function readSiteUrl(): URL | undefined {
  try {
    return new URL(readOrigin(process.env, "WEB_ORIGIN", "http://localhost:3000"));
  } catch {
    // Cấu hình sai đã được báo khi khởi động; ở đây chỉ bỏ các thẻ cần địa chỉ tuyệt đối.
    return undefined;
  }
}

export interface ShareImage {
  readonly url: string;
  readonly width?: number;
  readonly height?: number;
  readonly alt: string;
}

export const DEFAULT_SHARE_IMAGE: ShareImage = {
  url: "/og/trang-chu.png",
  width: 1200,
  height: 630,
  alt: "UD_NEXUS: nền tảng hỗ trợ sinh viên 9 trường Đại học Đà Nẵng lập đội và dự thi đổi mới sáng tạo",
};

export interface PublicPageMetadata {
  /** Đường dẫn chuẩn, bỏ bộ lọc và phân trang, để các biến thể trỏ về một địa chỉ. */
  readonly path: string;
  /** Tên trang trên tab; bỏ trống thì dùng tên mặc định của site. */
  readonly title?: string;
  /** Tên trên thẻ chia sẻ khi khác tên trang. */
  readonly shareTitle?: string;
  readonly description: string;
  readonly image?: ShareImage;
}

/** Tiêu đề, mô tả, địa chỉ chuẩn và thẻ chia sẻ cho trang ai cũng xem được. */
export function publicPageMetadata({
  path,
  title,
  shareTitle = title ?? "UD_NEXUS",
  description,
  image = DEFAULT_SHARE_IMAGE,
}: PublicPageMetadata): Metadata {
  const metadataBase = readSiteUrl();
  return {
    ...(title === undefined ? {} : { title }),
    ...(metadataBase === undefined ? {} : { metadataBase, alternates: { canonical: path } }),
    description,
    openGraph: {
      type: "website",
      locale: "vi_VN",
      siteName: "UD_NEXUS",
      url: path,
      title: shareTitle,
      description,
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: shareTitle,
      description,
      images: [image.url],
    },
  };
}
