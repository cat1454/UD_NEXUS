import type { CompetitionStatisticsReport } from "@/lib/statistics/endpoints";

import { METRIC_OPTIONS, chartBars, type StatisticsMetric } from "./competition-stats-model";

/** Biểu đồ thanh ngang một chỉ số; mỗi thanh có số ở cuối, số liệu đầy đủ nằm ở bảng bên dưới. */
export function CompetitionChart({
  report,
  metric,
}: {
  readonly report: CompetitionStatisticsReport;
  readonly metric: StatisticsMetric;
}) {
  const bars = chartBars(report, metric);
  const metricLabel = METRIC_OPTIONS.find(({ value }) => value === metric)!.label;
  return (
    <figure className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <figcaption className="font-medium text-text">
        {metricLabel}
        {bars.length < report.rows.length && (
          <span className="font-normal text-muted">
            {" "}
            · {bars.length} trên {report.rows.length} nhóm
          </span>
        )}
      </figcaption>
      <div
        role="img"
        aria-label={`Biểu đồ ${metricLabel.toLowerCase()}. Số liệu đầy đủ ở bảng bên dưới.`}
        className="flex flex-col gap-3 sm:gap-2"
      >
        {bars.map((bar) => (
          <div
            key={bar.key}
            title={`${bar.label}: ${bar.text}`}
            className="grid gap-x-4 gap-y-1 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-center"
          >
            <span className="text-sm break-words text-text">{bar.label}</span>
            <span className="flex items-center gap-2 border-l border-border-control">
              <span
                className="ui-bar-fill block h-5 rounded-r-sm bg-primary"
                style={{ width: `calc((100% - 8.5rem) * ${bar.share})` }}
              />
              <span className="text-sm whitespace-nowrap text-text tabular-nums">{bar.text}</span>
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}
