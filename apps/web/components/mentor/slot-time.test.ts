import { describe, expect, it } from "vitest";

import {
  formatDateTime,
  formatDatetimeLocalHint,
  parseLocalDateTimeIso,
  toDatetimeLocalValue,
} from "./slot-time";

describe("slot-time", () => {
  it("định dạng ngày giờ theo giờ Việt Nam 24 giờ HH:mm dd/MM/yyyy", () => {
    expect(formatDateTime("2026-12-20T02:12:00.000Z")).toBe("09:12 20/12/2026");
    expect(formatDateTime("2026-12-20T17:30:00.000Z")).toBe("00:30 21/12/2026");
    expect(formatDateTime("không phải ngày")).toBe("không phải ngày");
  });

  it("chuyển đổi qua lại với datetime-local theo UTC+7", () => {
    const iso = "2026-12-20T07:05:00.000Z";
    expect(toDatetimeLocalValue(iso)).toBe("2026-12-20T14:05");
    expect(parseLocalDateTimeIso("2026-12-20T14:05")).toBe(iso);
    expect(parseLocalDateTimeIso("")).toBeNull();
    expect(parseLocalDateTimeIso("abc")).toBeNull();
  });

  it("trả gợi ý giờ Việt Nam khi giá trị datetime-local hợp lệ", () => {
    expect(formatDatetimeLocalHint("2026-12-20T14:05")).toBe("Giờ Việt Nam: 14:05 20/12/2026");
    expect(formatDatetimeLocalHint("")).toBeUndefined();
    expect(formatDatetimeLocalHint("abc")).toBeUndefined();
  });
});
