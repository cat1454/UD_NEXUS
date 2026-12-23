"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button, EmptyState, ErrorAlert, LoadingSkeleton, TextField } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import type { AdminN11Report } from "@/lib/admin/n11-statistics/endpoints";

import { NO_DATA, dateRangeQuery, formatNumber, parseDateParam } from "./format";
import { InterSchoolMatrix } from "./inter-school-matrix";
import { InterSchoolRates } from "./inter-school-rates";
import { MetricCards } from "./metric-cards";
import { useStatistics } from "./use-statistics";

const API_PATH = "/api/v1/admin/stats/inter-school-matrix";

/** Chỉ số N11 và ma trận liên trường toàn hệ thống (SC-40, API-129, API-203). */
export function InterSchoolStats() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const from = parseDateParam(searchParams.get("from"));
  const to = parseDateParam(searchParams.get("to"));
  const [draft, setDraft] = useState({ from, to });
  const isRangeInvalid = draft.from !== "" && draft.to !== "" && draft.to < draft.from;
  const range = to !== "" && to < from ? "" : dateRangeQuery(from, to);
  const { state, retry } = useStatistics<AdminN11Report>(`${API_PATH}${range}`);
  const report = state.kind === "ready" ? state.data : undefined;
  const shown = report ?? (state.kind === "loading" ? state.previous : undefined);

  function applyRange(next: { from: string; to: string }) {
    const params = new URLSearchParams(searchParams.toString());
    for (const key of ["from", "to"] as const) {
      if (next[key] === "") params.delete(key);
      else params.set(key, next[key]);
    }
    const query = params.toString();
    router.replace(query === "" ? "/admin/stats" : `/admin/stats?${query}`, {
      scroll: false,
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isRangeInvalid) applyRange(draft);
  }

  return (
    <section aria-labelledby="inter-school-heading" className="flex flex-col gap-5">
      <h2 id="inter-school-heading" className="text-xl font-semibold text-text">
        Kết nối liên trường
      </h2>
      <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
        <TextField
          label="Từ ngày"
          type="date"
          value={draft.from}
          max={draft.to || undefined}
          onChange={(event) => setDraft({ ...draft, from: event.target.value })}
        />
        <TextField
          label="Đến hết ngày"
          type="date"
          value={draft.to}
          onChange={(event) => setDraft({ ...draft, to: event.target.value })}
          error={isRangeInvalid ? "Ngày kết thúc phải bằng hoặc sau ngày bắt đầu." : undefined}
        />
        <Button type="submit" variant="primary">
          Xem số liệu
        </Button>
        {(from !== "" || to !== "") && (
          <Button
            type="button"
            variant="text"
            onClick={() => {
              setDraft({ from: "", to: "" });
              applyRange({ from: "", to: "" });
            }}
          >
            Xóa khoảng ngày
          </Button>
        )}
        <a
          href={`${API_PATH}/export.xlsx${range}`}
          download
          className={`${actionStyles("secondary")} sm:ml-auto`}
        >
          Xuất Excel
        </a>
      </form>

      {state.kind === "error" && (
        <ErrorAlert
          title="Không tải được thống kê liên trường"
          message={state.problem.message}
          hint={state.problem.hint}
          correlationId={state.problem.correlationId}
          onRetry={retry}
        />
      )}
      {state.kind === "loading" && shown === undefined && (
        <LoadingSkeleton variant="table" count={4} label="Đang tải thống kê liên trường" />
      )}
      {shown !== undefined && (
        <div aria-busy={state.kind === "loading"} className="flex flex-col gap-5">
          <MetricCards
            metrics={shown.metrics}
            dataQuality={shown.dataQuality}
            setup={{
              value:
                shown.metrics.setupDuration.meanHours === null
                  ? NO_DATA
                  : `${formatNumber(shown.metrics.setupDuration.meanHours)} giờ`,
              note: `Trung bình ${shown.metrics.setupDuration.sampleSize} cuộc thi đã công bố`,
            }}
          />
          {shown.universities.length === 0 ? (
            <EmptyState
              title="Chưa có đội trong khoảng ngày này"
              description="Chọn khoảng ngày rộng hơn để xem ma trận liên trường."
            />
          ) : (
            <>
              <InterSchoolMatrix universities={shown.universities} pairs={shown.pairs} />
              <InterSchoolRates rows={shown.metrics.interSchoolRateByUniversity} />
            </>
          )}
        </div>
      )}
    </section>
  );
}
