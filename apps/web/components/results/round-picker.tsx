"use client";
// Chọn vòng để tổng hợp và công bố kết quả khi mở màn hình không kèm vòng (SC-29). Không chọn sẵn vòng nào.
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import { EmptyState, LoadingSkeleton, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  getOrganizerCompetition,
  type OrganizerCompetitionDetail,
} from "@/lib/organizer/workspace-api";
import { formatRoundLabel } from "@/lib/rounds/round-label";

type OrganizerRound = OrganizerCompetitionDetail["rounds"][number];

type State =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly rounds: readonly OrganizerRound[] }
  | { readonly kind: "error" };

/** Chỉ vòng đang chấm hoặc đã kết thúc mới có kết quả để tổng hợp. */
export function hasResults(round: Pick<OrganizerRound, "status">): boolean {
  return round.status === "JUDGING" || round.status === "DONE";
}

export function RoundPicker({ competitionId }: { readonly competitionId: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const manageHref = `/organizer/competitions/${encodeURIComponent(competitionId)}` as Route;

  useEffect(() => {
    let isActive = true;
    getOrganizerCompetition(competitionId).then(
      (competition) => isActive && setState({ kind: "ready", rounds: competition.rounds }),
      () => isActive && setState({ kind: "error" }),
    );
    return () => {
      isActive = false;
    };
  }, [competitionId]);

  if (state.kind === "loading") {
    return <LoadingSkeleton variant="lines" count={3} label="Đang tải danh sách vòng thi" />;
  }
  if (state.kind === "error" || state.rounds.length === 0) {
    return (
      <EmptyState
        headingLevel={2}
        title="Chưa chọn vòng thi"
        description="Mở màn hình này từ danh sách vòng thi của cuộc thi để tổng hợp và công bố kết quả."
        action={
          <Link href={manageHref} className={actionStyles("secondary")}>
            Đến danh sách vòng thi
          </Link>
        }
      />
    );
  }
  return (
    <section aria-labelledby="round-picker-heading" className="flex flex-col gap-3">
      <h2 id="round-picker-heading" className="text-lg font-semibold text-text">
        Chọn vòng thi
      </h2>
      <ul className="flex flex-col gap-2">
        {state.rounds.map((round) => {
          const label = formatRoundLabel(round.seq, round.name);
          return (
            <li
              key={round.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4"
            >
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="font-medium text-text [overflow-wrap:anywhere]">{label}</span>
                <StatusBadge status={round.status} />
              </span>
              {hasResults(round) ? (
                <Link
                  prefetch={false}
                  href={`${manageHref}/results?roundId=${round.id}` as Route}
                  aria-label={`Mở kết quả ${label}`}
                  className={actionStyles("secondary", "sm")}
                >
                  Mở kết quả
                </Link>
              ) : (
                <span className="text-sm text-muted">Chưa có kết quả, vòng chưa chấm điểm</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
