import {
  STATISTICS_GROUP_BY,
  type CompetitionStatisticsReport,
  type StatisticsCounts,
  type StatisticsGroupBy,
} from "@/lib/statistics/endpoints";

import { formatNumber, formatPercent } from "./format";

export const STATISTICS_API_PATH = "/api/v1/stats/competitions";

export const GROUP_OPTIONS: readonly {
  readonly value: StatisticsGroupBy;
  readonly label: string;
  readonly header: string;
}[] = [
  { value: "YEAR", label: "Theo năm", header: "Năm" },
  { value: "UNIT", label: "Theo đơn vị", header: "Đơn vị tổ chức" },
  { value: "UNIVERSITY", label: "Theo trường", header: "Trường tham gia" },
];

export type StatisticsMetric =
  "competitions" | "teams" | "students" | "submissions" | "awards" | "submissionRate";

export const METRIC_OPTIONS: readonly {
  readonly value: StatisticsMetric;
  readonly label: string;
}[] = [
  { value: "competitions", label: "Cuộc thi" },
  { value: "teams", label: "Đội" },
  { value: "students", label: "Sinh viên" },
  { value: "submissions", label: "Bài nộp" },
  { value: "awards", label: "Giải" },
  { value: "submissionRate", label: "Tỷ lệ đội có nộp bài" },
];

export interface StatisticsFilters {
  readonly groupBy: StatisticsGroupBy;
  readonly metric: StatisticsMetric;
  readonly year: string;
  readonly organizerUnitId: string;
  readonly universityId: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const YEAR_PATTERN = /^20\d{2}$/;

const matching = (value: string | null, pattern: RegExp) =>
  value !== null && pattern.test(value) ? value : "";

/** Đọc bộ lọc từ URL; giá trị sai bị bỏ qua để không gọi API với tham số lỗi. */
export function parseStatisticsFilters(params: Pick<URLSearchParams, "get">): StatisticsFilters {
  return {
    groupBy: STATISTICS_GROUP_BY.find((value) => value === params.get("groupBy")) ?? "YEAR",
    metric: METRIC_OPTIONS.find(({ value }) => value === params.get("metric"))?.value ?? "teams",
    year: matching(params.get("year"), YEAR_PATTERN),
    organizerUnitId: matching(params.get("organizerUnitId"), UUID_PATTERN),
    universityId: matching(params.get("universityId"), UUID_PATTERN),
  };
}

/** Tham số dùng chung cho API-201 và API-202 nên màn hình và tệp Excel cùng bộ lọc. */
export function statisticsQuery(filters: StatisticsFilters): string {
  const params = new URLSearchParams({ groupBy: filters.groupBy });
  for (const key of ["year", "organizerUnitId", "universityId"] as const) {
    if (filters[key] !== "") params.set(key, filters[key]);
  }
  return params.toString();
}

export function formatMetric(counts: StatisticsCounts, metric: StatisticsMetric): string {
  return metric === "submissionRate"
    ? formatPercent(counts.submissionRate)
    : formatNumber(counts[metric]);
}

export interface ChartBar {
  readonly key: string;
  readonly label: string;
  readonly text: string;
  /** Độ dài thanh so với giá trị lớn nhất, 0..1. */
  readonly share: number;
}

const MAX_BARS = 10;

/** Tối đa mười thanh: năm giữ thứ tự thời gian, đơn vị và trường lấy giá trị lớn nhất trước. */
export function chartBars(
  { rows, filters }: Pick<CompetitionStatisticsReport, "rows" | "filters">,
  metric: StatisticsMetric,
): readonly ChartBar[] {
  const ordered =
    filters.groupBy === "YEAR"
      ? rows
      : [...rows].sort((a, b) => (b[metric] ?? 0) - (a[metric] ?? 0));
  const shown = ordered.slice(0, MAX_BARS);
  const max =
    metric === "submissionRate" ? 1 : Math.max(1, ...shown.map((row) => row[metric] ?? 0));
  return shown.map((row) => ({
    key: row.key,
    label: row.label,
    text: formatMetric(row, metric),
    share: (row[metric] ?? 0) / max,
  }));
}

interface NamedOption {
  readonly id: string;
  readonly name: string;
}

/** Phạm vi của tệp Excel theo bộ lọc đang chọn, ghi cạnh nút xuất. */
export function describeExportScope(
  filters: Pick<StatisticsFilters, "groupBy" | "year" | "organizerUnitId" | "universityId">,
  options: {
    readonly units: readonly NamedOption[];
    readonly universities: readonly NamedOption[];
  },
): string {
  const nameOf = (list: readonly NamedOption[], id: string) =>
    list.find((option) => option.id === id)?.name ?? "đang chọn";
  const group = GROUP_OPTIONS.find(({ value }) => value === filters.groupBy)!.label.toLowerCase();
  return [
    `Tệp nhóm ${group}`,
    filters.year === "" ? "tất cả năm" : `năm ${filters.year}`,
    filters.organizerUnitId === ""
      ? "tất cả đơn vị"
      : `đơn vị ${nameOf(options.units, filters.organizerUnitId)}`,
    filters.universityId === ""
      ? "tất cả trường"
      : `trường ${nameOf(options.universities, filters.universityId)}`,
  ].join(" · ");
}
