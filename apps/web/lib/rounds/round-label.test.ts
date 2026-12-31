import { describe, expect, it } from "vitest";

import { formatRoundLabel } from "./round-label";

describe("formatRoundLabel", () => {
  it("thêm số vòng khi tên chưa có", () => {
    expect(formatRoundLabel(2, "Chung kết")).toBe("Vòng 2: Chung kết");
  });

  it("không lặp số khi tên đã mở đầu bằng số vòng", () => {
    expect(formatRoundLabel(1, "Vòng 1 · Hồ sơ ý tưởng")).toBe("Vòng 1 · Hồ sơ ý tưởng");
    expect(formatRoundLabel(1, "vòng 1")).toBe("vòng 1");
  });

  it("chỉ coi là trùng khi đúng số vòng", () => {
    expect(formatRoundLabel(1, "Vòng 10 đội")).toBe("Vòng 1: Vòng 10 đội");
    expect(formatRoundLabel(3, "  ")).toBe("Vòng 3");
  });
});
