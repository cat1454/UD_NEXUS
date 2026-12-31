import { describe, expect, it } from "vitest";

import {
  chartBars,
  describeExportScope,
  parseStatisticsFilters,
  statisticsQuery,
  type StatisticsFilters,
} from "./competition-stats-model";

const UNIT_ID = "01940000-0000-7000-8000-000000000001";
const row = (key: string, teams: number, submissionRate: number | null = null) => ({
  key,
  label: key,
  competitions: 1,
  teams,
  students: 0,
  submissions: 0,
  submittedTeams: 0,
  submissionRate,
  awards: 0,
});
const filters = (groupBy: StatisticsFilters["groupBy"]) => ({
  groupBy,
  year: null,
  organizerUnitId: null,
  universityId: null,
});

describe("phạm vi tệp xuất (T-558)", () => {
  const options = { units: [{ id: UNIT_ID, name: "Đoàn trường" }], universities: [] };
  it("nêu đủ điều kiện đang lọc", () => {
    const scope = { groupBy: "YEAR", year: "", organizerUnitId: "", universityId: "" } as const;
    expect(describeExportScope(scope, options)).toMatch(
      /tất cả năm · tất cả đơn vị · tất cả trường$/,
    );
    expect(
      describeExportScope({ ...scope, year: "2026", organizerUnitId: UNIT_ID }, options),
    ).toContain("năm 2026 · đơn vị Đoàn trường");
  });
});

describe("bộ lọc thống kê (T-428)", () => {
  it("đọc URL, bỏ giá trị sai và không gửi chỉ số đang xem lên API", () => {
    const parsed = parseStatisticsFilters(
      new URLSearchParams(
        `groupBy=UNIT&metric=awards&year=2026&organizerUnitId=${UNIT_ID}&universityId=x`,
      ),
    );
    expect(parsed).toMatchObject({ groupBy: "UNIT", metric: "awards", universityId: "" });
    expect(statisticsQuery(parsed)).toBe(`groupBy=UNIT&year=2026&organizerUnitId=${UNIT_ID}`);
    expect(parseStatisticsFilters(new URLSearchParams("groupBy=Z&metric=Z&year=26"))).toEqual({
      groupBy: "YEAR",
      metric: "teams",
      year: "",
      organizerUnitId: "",
      universityId: "",
    });
  });
});

describe("thanh biểu đồ (T-428)", () => {
  it("năm giữ thứ tự, đơn vị xếp giảm dần và cắt còn mười", () => {
    const rows = Array.from({ length: 12 }, (_, index) => row(`r${index}`, index));
    expect(chartBars({ rows, filters: filters("YEAR") }, "teams")[0]?.key).toBe("r0");
    const units = chartBars({ rows, filters: filters("UNIT") }, "teams");
    expect(units).toHaveLength(10);
    expect(units[0]).toMatchObject({ key: "r11", share: 1, text: "11" });
  });

  it("tỷ lệ đo trên thang 100%, không theo giá trị lớn nhất", () => {
    const bars = chartBars(
      { rows: [row("a", 2, 0.5), row("b", 0)], filters: filters("YEAR") },
      "submissionRate",
    );
    expect(bars.map((bar) => [bar.share, bar.text])).toEqual([
      [0.5, "50%"],
      [0, "Chưa có dữ liệu"],
    ]);
  });
});
