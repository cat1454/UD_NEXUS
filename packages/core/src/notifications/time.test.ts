import { describe, expect, it } from "vitest";

import { formatNotificationTime } from "./time";

describe("formatNotificationTime", () => {
  it("ghi giờ Việt Nam dạng 24 giờ, không phụ thuộc múi giờ máy chủ", () => {
    expect(formatNotificationTime(new Date("2026-12-24T15:15:56.561Z"))).toBe(
      "22:15 ngày 24/12/2026 (GMT+7)",
    );
  });

  it("sang ngày hôm sau và ghi nửa đêm là 00", () => {
    expect(formatNotificationTime(new Date("2026-12-31T17:05:00Z"))).toBe(
      "00:05 ngày 01/01/2027 (GMT+7)",
    );
  });
});
