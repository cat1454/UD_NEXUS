import { describe, expect, it } from "vitest";

import { dockInset } from "./dock-inset";

describe("dockInset", () => {
  it("trả 0 khi khung chat không chồng lên vùng nội dung chính", () => {
    expect(dockInset(800, 900, 800)).toBe(0);
    expect(dockInset(800, 816, 800)).toBe(0);
  });

  it("cộng thêm 16px đệm khi khung chat chồng lên vùng nội dung chính", () => {
    expect(dockInset(1000, 900, 1000)).toBe(116);
    expect(dockInset(1000, 1000, 1000)).toBe(16);
  });

  it("trả 0 nếu chừa chỗ làm vùng nội dung chính còn dưới 480px", () => {
    // 600 - 120 = 480 -> vẫn giữ khoảng chừa.
    expect(dockInset(600, 496, 600)).toBe(120);
    // 600 - 121 = 479 -> trả 0.
    expect(dockInset(600, 495, 600)).toBe(0);
  });
});
