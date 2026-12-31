import { describe, expect, it } from "vitest";

import { MAX_PHOTO_INPUT_BYTES, PhotoInputError, fitPhoto, shrinkPhoto } from "./shrink-photo";

describe("fitPhoto", () => {
  it("thu cạnh dài về 2000 px, giữ tỉ lệ", () => {
    expect(fitPhoto(6000, 4000)).toEqual({ width: 2000, height: 1333 });
    expect(fitPhoto(3000, 6000)).toEqual({ width: 1000, height: 2000 });
  });

  it("không phóng to ảnh nhỏ", () => {
    expect(fitPhoto(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("shrinkPhoto", () => {
  it("báo lỗi rõ khi ảnh gốc quá lớn, không giải nén ảnh", async () => {
    const file = new File([new Uint8Array(MAX_PHOTO_INPUT_BYTES + 1)], "a.jpg");
    await expect(shrinkPhoto(file)).rejects.toThrow(PhotoInputError);
  });
});
