import { describe, expect, it } from "vitest";

import { isUniqueViolation } from "./prisma-errors";

describe("isUniqueViolation", () => {
  it("nhận lỗi P2002 dù là Error hay object thường", () => {
    expect(isUniqueViolation(Object.assign(new Error("trùng"), { code: "P2002" }))).toBe(true);
    expect(isUniqueViolation({ code: "P2002" })).toBe(true);
  });

  it.each([null, undefined, "P2002", new Error("P2002"), { code: "P2025" }, { code: 2002 }])(
    "bỏ qua giá trị không phải lỗi trùng khóa: %j",
    (error) => {
      expect(isUniqueViolation(error)).toBe(false);
    },
  );
});
