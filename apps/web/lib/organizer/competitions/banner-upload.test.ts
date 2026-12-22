import { describe, expect, it } from "vitest";

import {
  MAX_BANNER_IMAGE_BYTES,
  detectBannerImageType,
  readBannerImageMultipart,
} from "./banner-upload";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
]);

function makeMultipartRequest(file: File): Request {
  const form = new FormData();
  form.set("file", file);
  return new Request("http://localhost:3000/api/v1/organizer/competitions/x/banner", {
    method: "PUT",
    body: form,
  });
}

describe("banner-upload", () => {
  it("nhận diện đúng PNG, JPEG, WebP theo chữ ký byte đầu", () => {
    expect(detectBannerImageType(PNG_BYTES)).toEqual({ contentType: "image/png", ext: "png" });
    expect(detectBannerImageType(JPEG_BYTES)).toEqual({ contentType: "image/jpeg", ext: "jpg" });
    expect(detectBannerImageType(WEBP_BYTES)).toEqual({ contentType: "image/webp", ext: "webp" });
  });

  it("chặn tệp SVG/HTML giả mạo đuôi .png", async () => {
    const fakePng = new File(["<svg onload=alert(1)></svg>"], "banner.png", { type: "image/png" });
    await expect(readBannerImageMultipart(makeMultipartRequest(fakePng))).rejects.toMatchObject({
      errorCode: "INVALID_FILE_TYPE",
    });
  });

  it("chặn tệp rỗng và tệp vượt 5 MiB", async () => {
    const empty = new File([], "banner.png", { type: "image/png" });
    await expect(readBannerImageMultipart(makeMultipartRequest(empty))).rejects.toMatchObject({
      errorCode: "INVALID_FILE_TYPE",
    });

    const tooBig = new Uint8Array(MAX_BANNER_IMAGE_BYTES + 1);
    tooBig.set(PNG_BYTES, 0);
    const bigFile = new File([tooBig], "banner.png", { type: "image/png" });
    await expect(readBannerImageMultipart(makeMultipartRequest(bigFile))).rejects.toMatchObject({
      errorCode: "FILE_TOO_LARGE",
    });
  });

  it("đọc hợp lệ ảnh PNG và trả về đúng contentType/ext", async () => {
    const file = new File([PNG_BYTES], "bkshark.png", { type: "image/png" });
    const parsed = await readBannerImageMultipart(makeMultipartRequest(file));
    expect(parsed.contentType).toBe("image/png");
    expect(parsed.ext).toBe("png");
    expect(parsed.bytes).toEqual(PNG_BYTES);
  });
});
