import { describe, expect, it } from "vitest";

import { isUniqueViolation } from "./prisma-errors";

describe("isUniqueViolation", () => {
  it("nhận lỗi P2002 dù là Error hay object thường", () => {
    expect(isUniqueViolation(Object.assign(new Error("trùng"), { code: "P2002" }))).toBe(true);
    expect(isUniqueViolation({ code: "P2002" })).toBe(true);
  });

  it.each([
    { label: "null", error: null },
    { label: "undefined", error: undefined },
    { label: "chuỗi P2002", error: "P2002" },
    { label: "Error không có code", error: new Error("P2002") },
    { label: "mã Prisma khác", error: { code: "P2025" } },
    { label: "code dạng số", error: { code: 2002 } },
  ])("bỏ qua giá trị không phải lỗi trùng khóa: $label", ({ error }) => {
    expect(isUniqueViolation(error)).toBe(false);
  });
});
