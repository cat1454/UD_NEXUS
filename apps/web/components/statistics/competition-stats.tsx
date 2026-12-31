"use client";

import { useSearchParams } from "next/navigation";
import { useId, type ReactNode } from "react";

import { Button, DataTable, EmptyState, ErrorAlert, LoadingSkeleton } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import type { CompetitionStatisticsReport } from "@/lib/statistics/endpoints";

import { CompetitionChart } from "./competition-chart";
import {
  GROUP_OPTIONS,
  describeExportScope,
  METRIC_OPTIONS,
  STATISTICS_API_PATH,
  formatMetric,
  parseStatisticsFilters,
  statisticsQuery,
  type StatisticsFilters,
} from "./competition-stats-model";
import { replaceUrlParams } from "@/lib/portal/url-params";
import { useStatistics } from "./use-statistics";

const TOTAL_KEY = "total";

/** Thống kê cuộc thi theo năm, đơn vị, trường (SC-40, API-201, API-202), dùng cho Quản trị và BTC. */
export function CompetitionStats() {
  const searchParams = useSearchParams();
  const filters = parseStatisticsFilters(searchParams);
  const query = statisticsQuery(filters);
  const { state, retry } = useStatistics<CompetitionStatisticsReport>(
    `${STATISTICS_API_PATH}?${query}`,
  );
  const report = state.kind === "ready" ? state.data : undefined;
  const shown = report ?? (state.kind === "loading" ? state.previous : undefined);
  const options = shown?.options ?? { years: [], units: [], universities: [] };
  const hasFilters =
    filters.year !== "" || filters.organizerUnitId !== "" || filters.universityId !== "";

  const update = (changes: Partial<StatisticsFilters>) => replaceUrlParams(changes);

  return (
    <section aria-labelledby="competition-stats-heading" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 id="competition-stats-heading" className="text-xl font-semibold text-text">
          Cuộc thi
        </h2>
        <div className="flex min-w-0 flex-col gap-1.5 sm:items-end">
          <a
            href={`${STATISTICS_API_PATH}/export.xlsx?${query}`}
            download
            aria-describedby="competition-export-scope"
            className={actionStyles("secondary")}
          >
            Xuất Excel cuộc thi
          </a>
          <p id="competition-export-scope" className="text-sm text-muted sm:text-right">
            {describeExportScope(filters, options)}
          </p>
        </div>
      </div>

      <div
        role="group"
        aria-label="Cách nhóm số liệu"
        className="flex w-full rounded-lg bg-surface-sunken p-1 sm:w-fit"
      >
        {GROUP_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={filters.groupBy === option.value}
            onClick={() => update({ groupBy: option.value })}
            className={cx(
              "min-h-touch flex-1 rounded-md px-3 text-sm font-semibold sm:flex-none sm:px-4",
              filters.groupBy === option.value
                ? "bg-primary text-white"
                : "text-muted hover:text-text",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <FilterSelect
          label="Năm"
          value={filters.year}
          onChange={(year) => update({ year })}
          emptyLabel="Tất cả năm"
          options={options.years.map((year) => ({ id: String(year), name: String(year) }))}
        />
        <FilterSelect
          label="Đơn vị tổ chức"
          value={filters.organizerUnitId}
          onChange={(organizerUnitId) => update({ organizerUnitId })}
          emptyLabel="Tất cả đơn vị"
          options={options.units}
        />
        <FilterSelect
          label="Trường tham gia"
          value={filters.universityId}
          onChange={(universityId) => update({ universityId })}
          emptyLabel="Tất cả trường"
          options={options.universities}
        />
        <FilterSelect
          label="Chỉ số trên biểu đồ"
          value={filters.metric}
          onChange={(metric) => update({ metric: metric as StatisticsFilters["metric"] })}
          options={METRIC_OPTIONS.map(({ value, label }) => ({ id: value, name: label }))}
        />
      </div>

      {state.kind === "error" && (
        <ErrorAlert
          title="Không tải được thống kê cuộc thi"
          message={state.problem.message}
          hint={state.problem.hint}
          correlationId={state.problem.correlationId}
          onRetry={retry}
        />
      )}
      {state.kind === "loading" && shown === undefined && (
        <LoadingSkeleton variant="table" count={4} label="Đang tải thống kê cuộc thi" />
      )}
      {shown !== undefined &&
        (shown.rows.length === 0 ? (
          <EmptyState
            title="Chưa có số liệu"
            description={
              hasFilters
                ? "Không có cuộc thi khớp bộ lọc đang chọn."
                : "Số liệu sẽ xuất hiện khi có cuộc thi được công bố."
            }
            action={
              hasFilters ? (
                <Button
                  variant="secondary"
                  onClick={() => update({ year: "", organizerUnitId: "", universityId: "" })}
                >
                  Xóa bộ lọc
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div aria-busy={state.kind === "loading"} className="flex flex-col gap-5">
            <CompetitionChart report={shown} metric={filters.metric} />
            <StatisticsTable report={shown} />
          </div>
        ))}
    </section>
  );
}

function StatisticsTable({ report }: { readonly report: CompetitionStatisticsReport }) {
  const header = GROUP_OPTIONS.find(({ value }) => value === report.filters.groupBy)!.header;
  const rows = [...report.rows, { ...report.total, key: TOTAL_KEY, label: "Tổng (không trùng)" }];
  const emphasize = (key: string, content: ReactNode) =>
    key === TOTAL_KEY ? <strong className="font-semibold">{content}</strong> : content;
  return (
    <div className="flex flex-col gap-2">
      <DataTable
        caption="Số liệu cuộc thi"
        rows={rows}
        rowKey={(row) => row.key}
        columns={[
          { key: "label", header, cell: (row) => emphasize(row.key, row.label) },
          ...METRIC_OPTIONS.map(({ value, label }) => ({
            key: value,
            header: label,
            numeric: true,
            cell: (row: (typeof rows)[number]) => emphasize(row.key, formatMetric(row, value)),
          })),
        ]}
      />
      <p className="text-sm text-muted">
        Năm tính theo ngày mở vòng 1. Đội liên trường có mặt ở từng trường nhưng chỉ tính một lần
        trong dòng tổng. Không tính phiên ghép đội thử và đội đã rút.
      </p>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  options,
  emptyLabel,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly options: readonly { readonly id: string; readonly name: string }[];
  /** Nhãn của lựa chọn "không lọc"; bỏ trống khi luôn phải chọn một giá trị. */
  readonly emptyLabel?: string;
  readonly onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text"
      >
        {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
        {value !== "" && !options.some((option) => option.id === value) && (
          <option value={value}>Đang chọn</option>
        )}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </div>
  );
}
