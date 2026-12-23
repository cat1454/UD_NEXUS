import { describe, expect, it } from "vitest";

import { NO_DATA, dateRangeQuery, formatPercent, parseDateParam } from "./format";

describe("định dạng thống kê", () => {
  it("khoảng ngày gồm trọn ngày cuối theo GMT+7", () => {
    const params = new URLSearchParams(dateRangeQuery("2026-12-01", "2026-12-31"));
    expect(params.get("from")).toBe("2026-12-01T00:00:00.000+07:00");
    expect(new Date(params.get("to")!).toISOString()).toBe("2026-12-31T16:59:59.999Z");
    expect(dateRangeQuery("", "")).toBe("");
  });

  it.each([null, "2026-02-30", "2026-13-01", "hôm nay", "2026-1-1"])("bỏ ngày sai %s", (value) => {
    expect(parseDateParam(value)).toBe("");
  });

  it("không hiện 0% khi chưa có mẫu", () => {
    expect(formatPercent(null)).toBe(NO_DATA);
    expect(formatPercent(0.625)).toBe("62,5%");
  });
});
