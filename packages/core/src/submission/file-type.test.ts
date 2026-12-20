import { describe, expect, it } from "vitest";

import { detectSubmissionFileType } from "./file-type";

describe("N09: chữ ký và định dạng tệp", () => {
  const pdf = Buffer.from("%PDF-1.7\n");
  const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0);

  it("nhận chữ ký PDF, PNG, JPEG và chuẩn hóa phần mở rộng", () => {
    expect(detectSubmissionFileType("deck.PDF", "application/octet-stream", pdf)).toBe(
      "application/pdf",
    );
    expect(detectSubmissionFileType("logo.png", "image/png", png)).toBe("image/png");
    expect(detectSubmissionFileType("photo.jpeg", "image/jpeg", jpeg)).toBe("image/jpeg");
  });

  it("từ chối PDF giả, sai loại khai báo, sai đuôi và chữ ký thiếu byte", () => {
    expect(detectSubmissionFileType("fake.pdf", "application/pdf", png)).toBeUndefined();
    expect(detectSubmissionFileType("deck.pdf", "image/png", pdf)).toBeUndefined();
    expect(detectSubmissionFileType("pdf", "application/pdf", pdf)).toBeUndefined();
    expect(detectSubmissionFileType("logo.png", "image/png", png.subarray(0, 7))).toBeUndefined();
    expect(
      detectSubmissionFileType("bad.pdf", "application/pdf", Buffer.from("%PDF-junk")),
    ).toBeUndefined();
  });
});
