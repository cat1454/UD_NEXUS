"use client";

import { ErrorAlert, LoadingSkeleton } from "@/components/ui";
import type { OrganizerN11Report } from "@/lib/admin/n11-statistics/endpoints";

import { NO_DATA, formatNumber } from "./format";
import { InterSchoolRates } from "./inter-school-rates";
import { MetricCards } from "./metric-cards";
import { useStatistics } from "./use-statistics";

const SETUP_NOTES = {
  MEASURED: "Từ lúc tạo đến lúc công bố",
  NOT_PUBLISHED: "Cuộc thi chưa công bố",
  AUDIT_MISSING: "Thiếu nhật ký công bố",
} as const;

/** Chỉ số của một cuộc thi cho BTC (SC-40, API-108). */
export function CompetitionMetrics({ competitionId }: { readonly competitionId: string }) {
  const { state, retry } = useStatistics<OrganizerN11Report>(
    `/api/v1/organizer/competitions/${competitionId}/stats`,
  );
  if (state.kind === "loading") {
    return <LoadingSkeleton variant="table" count={4} label="Đang tải chỉ số cuộc thi" />;
  }
  if (state.kind === "error") {
    return (
      <ErrorAlert
        title="Không tải được chỉ số cuộc thi"
        message={state.problem.message}
        hint={state.problem.hint}
        correlationId={state.problem.correlationId}
        onRetry={retry}
      />
    );
  }
  const { metrics, dataQuality } = state.data;
  return (
    <div className="flex flex-col gap-5">
      <MetricCards
        metrics={metrics}
        dataQuality={dataQuality}
        setup={{
          value:
            metrics.setupDuration.valueHours === null
              ? NO_DATA
              : `${formatNumber(metrics.setupDuration.valueHours)} giờ`,
          note: SETUP_NOTES[metrics.setupDuration.status],
        }}
      />
      {metrics.interSchoolRateByUniversity.length > 0 && (
        <InterSchoolRates rows={metrics.interSchoolRateByUniversity} />
      )}
    </div>
  );
}
