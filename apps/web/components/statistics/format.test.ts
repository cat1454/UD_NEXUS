import { describe, expect, it } from "vitest";

import {
  NO_DATA,
  dateRangeQuery,
  describePeriod,
  describeReportPeriod,
  formatPercent,
  parseDateParam,
} from "./format";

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

  it("ghi khoảng ngày bằng chữ", () => {
    expect(describePeriod("2026-12-01", "2026-12-31")).toBe("từ 01/12/2026 đến hết 31/12/2026");
    expect(describePeriod("", "2026-12-31")).toBe("đến hết 31/12/2026");
    expect(describePeriod("2026-12-01", "")).toBe("từ 01/12/2026 đến nay");
    expect(describePeriod("", "")).toBe("toàn bộ thời gian");
  });

  it("đổi mốc ISO máy chủ trả về sang ngày GMT+7", () => {
    expect(
      describeReportPeriod({
        from: "2026-11-30T17:00:00.000Z",
        to: "2026-12-31T16:59:59.999Z",
      }),
    ).toBe("từ 01/12/2026 đến hết 31/12/2026");
    expect(describeReportPeriod({ from: null, to: null })).toBe("toàn bộ thời gian");
  });

  it("không hiện 0% khi chưa có mẫu", () => {
    expect(formatPercent(null)).toBe(NO_DATA);
    expect(formatPercent(0.625)).toBe("62,5%");
  });
});
