import { describe, expect, it } from "vitest";

import { hasResults } from "./round-picker";

describe("hasResults", () => {
  it("chỉ mở kết quả của vòng đang chấm hoặc đã kết thúc", () => {
    expect(hasResults({ status: "JUDGING" })).toBe(true);
    expect(hasResults({ status: "DONE" })).toBe(true);
    expect(hasResults({ status: "OPEN" })).toBe(false);
  });
});
