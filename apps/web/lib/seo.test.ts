import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_SHARE_IMAGE, publicPageMetadata } from "./seo";

afterEach(() => vi.unstubAllEnvs());

describe("publicPageMetadata", () => {
  it("tạo địa chỉ chuẩn và thẻ chia sẻ theo WEB_ORIGIN lúc chạy", () => {
    vi.stubEnv("WEB_ORIGIN", "https://nexus.example.test");

    const metadata = publicPageMetadata({ path: "/feed", title: "Bảng tin", description: "Mô tả" });

    expect(String(metadata.metadataBase)).toBe("https://nexus.example.test/");
    expect(metadata.alternates?.canonical).toBe("/feed");
    expect(metadata.title).toBe("Bảng tin");
    expect(metadata.openGraph).toMatchObject({
      url: "/feed",
      title: "Bảng tin",
      description: "Mô tả",
      images: [DEFAULT_SHARE_IMAGE],
    });
  });

  it("không khai tiêu đề thì giữ tên mặc định của site và dùng tên chia sẻ riêng", () => {
    const metadata = publicPageMetadata({ path: "/", shareTitle: "Tên chia sẻ", description: "x" });

    expect(metadata).not.toHaveProperty("title");
    expect(metadata.openGraph?.title).toBe("Tên chia sẻ");
  });

  it("WEB_ORIGIN sai thì bỏ địa chỉ chuẩn thay vì làm hỏng trang", () => {
    vi.stubEnv("WEB_ORIGIN", "khong-phai-dia-chi");

    const metadata = publicPageMetadata({ path: "/feed", description: "x" });

    expect(metadata).not.toHaveProperty("alternates");
    expect(metadata).not.toHaveProperty("metadataBase");
  });
});
