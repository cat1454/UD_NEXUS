"use client";

import type { CompetitionPhase } from "@ud-nexus/core/competition";

import { cx } from "@/components/ui/cx";

import {
  COMPETITION_PHASE_OPTIONS,
  statusOptionsForPhase,
  type CompetitionPortalFilters,
} from "./portal-model";

export interface CompetitionPhaseTabsProps {
  readonly phase: CompetitionPhase;
  readonly status: CompetitionPortalFilters["status"];
  readonly onPhaseChange: (phase: CompetitionPhase) => void;
  readonly onStatusChange: (status: CompetitionPortalFilters["status"]) => void;
}

/** Hai giai đoạn của Cổng cuộc thi, kèm hàng trạng thái chỉ gồm trạng thái của giai đoạn đang chọn. */
export function CompetitionPhaseTabs({
  phase,
  status,
  onPhaseChange,
  onStatusChange,
}: CompetitionPhaseTabsProps) {
  const statusOptions = statusOptionsForPhase(phase);
  return (
    <div className="flex flex-col gap-3">
      <div
        role="group"
        aria-label="Giai đoạn cuộc thi"
        className="inline-flex w-full rounded-lg bg-surface-sunken p-1 sm:w-fit"
      >
        {COMPETITION_PHASE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={phase === option.value}
            onClick={() => onPhaseChange(option.value)}
            className={cx(
              "min-h-touch flex-1 rounded-md px-4 text-sm font-semibold transition-colors duration-(--duration-fast) sm:flex-none",
              phase === option.value ? "bg-primary text-white" : "text-muted hover:text-text",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div
        role="group"
        aria-label="Lọc theo trạng thái cuộc thi"
        className="-mx-1 flex max-w-full flex-nowrap items-center gap-5 overflow-x-auto border-b border-border px-1"
      >
        <button
          type="button"
          aria-pressed={status === ""}
          onClick={() => onStatusChange("")}
          className={
            status === ""
              ? "-mb-px min-h-touch shrink-0 whitespace-nowrap border-b-2 border-primary px-0.5 text-sm font-semibold text-text transition-colors duration-(--duration-fast)"
              : "-mb-px min-h-touch shrink-0 whitespace-nowrap border-b-2 border-transparent px-0.5 text-sm font-medium text-muted transition-colors duration-(--duration-fast) hover:text-text"
          }
        >
          Tất cả trạng thái
        </button>
        {statusOptions.map((option) => {
          const selected = status === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onStatusChange(option.value)}
              className={
                selected
                  ? "-mb-px min-h-touch shrink-0 whitespace-nowrap border-b-2 border-primary px-0.5 text-sm font-semibold text-text transition-colors duration-(--duration-fast)"
                  : "-mb-px min-h-touch shrink-0 whitespace-nowrap border-b-2 border-transparent px-0.5 text-sm font-medium text-muted transition-colors duration-(--duration-fast) hover:text-text"
              }
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
