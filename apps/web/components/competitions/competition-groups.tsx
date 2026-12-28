"use client";

import { useId, useState } from "react";

import { cx } from "@/components/ui/cx";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Icon } from "@/components/ui/icons";
import { LoadingSkeleton } from "@/components/ui/states";

import { CompetitionList } from "./competition-list";
import { CompetitionPagination } from "./competition-pagination";
import {
  buildCompetitionsApiUrl,
  type CompetitionGroup,
  type CompetitionPortalFilters,
} from "./portal-model";
import { useCompetitionList } from "./use-competition-list";

/** Mở sẵn vài nhóm đầu; nhóm còn lại chỉ tải khi người dùng mở. */
const INITIALLY_OPEN_GROUPS = 2;

interface GroupProps {
  readonly group: CompetitionGroup;
  readonly filters: CompetitionPortalFilters;
  readonly initialServerTime: string;
  readonly isAgenda: boolean;
}

export function CompetitionGroups({
  groups,
  filters,
  initialServerTime,
  isAgenda,
}: Omit<GroupProps, "group"> & { readonly groups: readonly CompetitionGroup[] }) {
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group, index) => (
        <CompetitionGroupSection
          key={group.key}
          group={group}
          filters={filters}
          initialServerTime={initialServerTime}
          isAgenda={isAgenda}
          isInitiallyOpen={index < INITIALLY_OPEN_GROUPS}
        />
      ))}
    </div>
  );
}

function CompetitionGroupSection({
  group,
  filters,
  initialServerTime,
  isAgenda,
  isInitiallyOpen,
}: GroupProps & { readonly isInitiallyOpen: boolean }) {
  const [isOpen, setIsOpen] = useState(isInitiallyOpen);
  const panelId = useId();
  return (
    <div className="flex flex-col gap-4 border-b border-border pb-4">
      <h3>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={() => setIsOpen((prev) => !prev)}
          className="flex min-h-touch w-full items-center gap-2 rounded-md text-left text-base font-semibold text-text hover:text-primary"
        >
          <Icon
            name="arrow-right"
            className={cx(
              "shrink-0 text-muted transition-transform duration-(--duration-fast)",
              isOpen && "rotate-90",
            )}
          />
          <span className="min-w-0 break-words">{group.label}</span>
          <span className="shrink-0 text-sm font-normal text-muted">{group.count} cuộc thi</span>
        </button>
      </h3>
      <div id={panelId} hidden={!isOpen}>
        {isOpen && (
          <GroupPanel
            group={group}
            filters={filters}
            initialServerTime={initialServerTime}
            isAgenda={isAgenda}
          />
        )}
      </div>
    </div>
  );
}

function GroupPanel({ group, filters, initialServerTime, isAgenda }: GroupProps) {
  const [page, setPage] = useState(1);
  const { state, retry } = useCompetitionList(
    buildCompetitionsApiUrl({ ...filters, page }, group.key),
    { page, size: filters.size, initialServerTime },
  );

  if (state.kind === "loading") {
    return <LoadingSkeleton variant="card" count={1} label={`Đang tải nhóm ${group.label}`} />;
  }
  if (state.kind === "error") {
    return (
      <ErrorAlert
        title={`Không tải được nhóm ${group.label}`}
        message={state.error.message}
        hint={state.error.hint}
        correlationId={state.error.correlationId}
        onRetry={retry}
      />
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <CompetitionList
        items={state.items}
        view={filters.view}
        isPast={filters.phase === "PAST"}
        isAgenda={isAgenda}
        caption={`Cuộc thi thuộc nhóm ${group.label}`}
        serverTime={state.serverTime}
        serverOffsetMs={state.serverOffsetMs}
      />
      {state.meta.totalPages > 1 && (
        <CompetitionPagination
          label={`Phân trang nhóm ${group.label}`}
          meta={state.meta}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
