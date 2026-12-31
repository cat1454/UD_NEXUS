import type { OrganizerN11Report } from "@/lib/admin/n11-statistics/endpoints";

import { NO_DATA, formatNumber, formatPercent } from "./format";

type SharedMetrics = Pick<
  OrganizerN11Report["metrics"],
  "dropToTeamRate" | "firstSubmitValidRate" | "reportsPer1000Messages"
>;

export interface MetricCardsProps {
  readonly metrics: SharedMetrics;
  readonly dataQuality: OrganizerN11Report["dataQuality"];
  readonly setup: { readonly value: string; readonly note: string };
}

/** Bốn chỉ số N11; giá trị luôn kèm tử số và mẫu số để đọc đúng cỡ mẫu. */
export function MetricCards({ metrics, dataQuality, setup }: MetricCardsProps) {
  const { dropToTeamRate, firstSubmitValidRate, reportsPer1000Messages } = metrics;
  const unknownFirstSubmits =
    dataQuality.firstSubmitLegacyUnknown + dataQuality.firstSubmitUnobservable;
  const cards = [
    {
      label: "Phiên ghép đội thành công",
      value: formatPercent(dropToTeamRate.value),
      note: `${dropToTeamRate.numerator} / ${dropToTeamRate.denominator} phòng đã kết thúc`,
    },
    {
      label: "Hồ sơ hợp lệ ngay lần nộp đầu",
      value: formatPercent(firstSubmitValidRate.value),
      note:
        `${firstSubmitValidRate.numerator} / ${firstSubmitValidRate.denominator} hồ sơ` +
        (unknownFirstSubmits > 0
          ? `. Không tính ${unknownFirstSubmits} hồ sơ thiếu dữ liệu lần nộp đầu`
          : ""),
    },
    {
      label: "Báo cáo trên 1.000 tin nhắn",
      value: formatNumber(reportsPer1000Messages.value),
      note: `${reportsPer1000Messages.reportCount} báo cáo, ${reportsPer1000Messages.messageCount} tin nhắn`,
    },
    { label: "Thời gian chuẩn bị cuộc thi", ...setup },
  ];
  return (
    <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => (
        <div
          key={card.label}
          className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4"
        >
          <dt className="text-sm text-muted">{card.label}</dt>
          <dd
            className={
              card.value === NO_DATA
                ? "text-lg font-medium text-muted"
                : "text-2xl font-semibold text-text tabular-nums"
            }
          >
            {card.value}
          </dd>
          <dd className="text-sm text-muted">{card.note}</dd>
        </div>
      ))}
    </dl>
  );
}
