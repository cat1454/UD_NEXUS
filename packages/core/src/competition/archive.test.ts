import { describe, expect, it } from "vitest";

import { vietnamYearOf, vietnamYearRange } from "./archive";

describe("năm tổ chức theo GMT+7", () => {
  const lastSecond = new Date("2026-12-31T16:59:59.999Z");
  const midnight = new Date("2026-12-31T17:00:00.000Z");

  it("đổi năm lúc 0 giờ Việt Nam, không phải 0 giờ UTC", () => {
    expect(vietnamYearOf(lastSecond)).toBe(2026);
    expect(vietnamYearOf(midnight)).toBe(2027);
  });

  it("khoảng của năm khớp với năm của từng mốc", () => {
    expect(vietnamYearRange(2026).end).toEqual(midnight);
    expect(vietnamYearRange(2027).start).toEqual(midnight);
  });
});
