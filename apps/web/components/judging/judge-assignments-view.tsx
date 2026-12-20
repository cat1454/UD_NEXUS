"use client";

import { pageQuerySchema } from "@ud-nexus/core";
import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { z } from "zod";

import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  EmptyState,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import {
  ASSIGNMENT_PAGE_SIZE,
  buildJudgeAssignmentsQuery,
  buildJudgeAssignmentsUrlParams,
  collectJudgeAssignmentFacets,
  FACET_PAGE_SIZE,
  hasActiveAssignmentFilters,
  mergeCompetitionOptions,
  mergeRoundOptions,
  scopeRoundOptions,
  type CompetitionOption,
  type JudgeAssignmentFilters,
  type JudgeAssignmentListItem,
  type JudgeAssignmentListResponse,
  type JudgeAssignmentStatusFilter,
  type RoundOption,
} from "@/lib/judging/assignments-model";
import { fetchJudgeAssignments, JudgeScoreApiError } from "@/lib/judging/score-workspace-api";

import {
  describeDeadline,
  describeJudgeStatus,
  primaryActionLabel,
  STATUS_CHIPS,
  type DeadlineDisplay,
  type DeadlineTone,
} from "./judge-assignments-display";

type LoadState = "loading" | "ready" | "error";

const statusParamSchema = z.enum(["ASSIGNED", "IN_PROGRESS", "LOCKED"]);
const pageParamSchema = pageQuerySchema.pick({ page: true });

const selectClassName =
  "min-h-10 w-full rounded-md border border-border-control bg-surface px-3 py-2 text-sm pointer-coarse:min-h-touch text-text shadow-sm focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

function parseFiltersFromSearchParams(searchParams: URLSearchParams): JudgeAssignmentFilters {
  const competitionRaw = searchParams.get("competitionId") ?? "";
  const roundRaw = searchParams.get("roundId") ?? "";
  const statusRaw = searchParams.get("status") ?? "";
  const statusParsed = statusParamSchema.safeParse(statusRaw);
  return {
    competitionId: z.uuid().safeParse(competitionRaw).success ? competitionRaw : "",
    roundId: z.uuid().safeParse(roundRaw).success ? roundRaw : "",
    status: statusParsed.success ? statusParsed.data : "",
  };
}

function parsePageFromSearchParams(searchParams: URLSearchParams): number {
  const raw = searchParams.get("page");
  if (raw === null || !/^\d+$/.test(raw)) return 1;
  const parsed = pageParamSchema.safeParse({ page: raw });
  return parsed.success ? parsed.data.page : 1;
}

export function JudgeAssignmentsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseFiltersFromSearchParams(searchParams), [searchParams]);
  const page = useMemo(() => parsePageFromSearchParams(searchParams), [searchParams]);

  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [response, setResponse] = useState<JudgeAssignmentListResponse | null>(null);
  const [error, setError] = useState<JudgeScoreApiError | null>(null);
  const [facetSnapshot, setFacetSnapshot] = useState<{
    readonly competitions: CompetitionOption[];
    readonly rounds: RoundOption[];
  } | null>(null);
  const [facetError, setFacetError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loadedAt, setLoadedAt] = useState(0);

  const competitionFieldId = useId();
  const roundFieldId = useId();
  const filterPanelId = useId();

  const updateUrl = useCallback(
    (nextFilters: JudgeAssignmentFilters, nextPage: number) => {
      const qs = buildJudgeAssignmentsUrlParams(nextFilters, nextPage);
      router.replace(`/judge/assignments${qs}` as Route, { scroll: false });
    },
    [router],
  );

  // Load all unfiltered judge-scoped pages according to metadata so dropdowns cover every competition/round.
  useEffect(() => {
    const controller = new AbortController();
    void collectJudgeAssignmentFacets(fetchJudgeAssignments, {
      pageSize: FACET_PAGE_SIZE,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setFacetSnapshot(result);
        setFacetError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setFacetError(
          err instanceof Error
            ? "Không tải đầy đủ danh sách cuộc thi và vòng thi cho bộ lọc. Danh sách lựa chọn có thể chưa đầy đủ."
            : "Không tải đầy đủ bộ lọc.",
        );
      });
    return () => {
      controller.abort();
    };
  }, [reloadTick]);

  const requestKey = useMemo(
    () => `${buildJudgeAssignmentsQuery(filters, page, ASSIGNMENT_PAGE_SIZE)}#${reloadTick}`,
    [filters, page, reloadTick],
  );

  useEffect(() => {
    let active = true;
    const queryString = buildJudgeAssignmentsQuery(filters, page, ASSIGNMENT_PAGE_SIZE);
    void fetchJudgeAssignments(queryString)
      .then((result) => {
        if (!active) return;
        if (result.meta.total > 0 && page > result.meta.totalPages) {
          updateUrl(filters, Math.max(1, result.meta.totalPages));
          return;
        }
        setResponse(result);
        setLoadedAt(Date.now());
        setError(null);
        setLoadedKey(requestKey);
        setLoadState("ready");
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof JudgeScoreApiError
            ? err
            : new JudgeScoreApiError({
                statusCode: 0,
                errorCode: "NETWORK_ERROR",
                message: "Không tải được danh sách bài dự thi được phân công.",
                hint: "Kiểm tra kết nối mạng rồi thử tải lại.",
              }),
        );
        setLoadedKey(requestKey);
        setLoadState("error");
      });
    return () => {
      active = false;
    };
  }, [filters, page, requestKey, updateUrl]);

  const viewState: LoadState = loadedKey !== requestKey ? "loading" : loadState;

  const items = useMemo(() => response?.data ?? [], [response]);
  const competitions = useMemo(
    () => facetSnapshot?.competitions ?? mergeCompetitionOptions([], items),
    [facetSnapshot, items],
  );
  const rounds = useMemo(
    () => facetSnapshot?.rounds ?? mergeRoundOptions([], items),
    [facetSnapshot, items],
  );
  const meta = response?.meta ?? {
    page,
    size: ASSIGNMENT_PAGE_SIZE,
    total: 0,
    totalPages: 0,
  };
  const filtered = hasActiveAssignmentFilters(filters);
  const visibleRounds = useMemo(
    () => scopeRoundOptions(rounds, filters.competitionId),
    [rounds, filters.competitionId],
  );
  const warningCount = useMemo(() => items.filter((item) => item.linkWarning).length, [items]);

  const competitionHasSelected =
    !filters.competitionId || competitions.some((comp) => comp.id === filters.competitionId);
  const roundHasSelected =
    !filters.roundId || visibleRounds.some((round) => round.id === filters.roundId);

  const handleCompetitionChange = (competitionId: string) => {
    updateUrl({ ...filters, competitionId, roundId: "" }, 1);
  };

  const handleRoundChange = (roundId: string) => {
    updateUrl({ ...filters, roundId }, 1);
  };

  const handleStatusChange = (status: JudgeAssignmentStatusFilter) => {
    updateUrl({ ...filters, status }, 1);
  };

  const handleClearFilters = () => {
    updateUrl({ competitionId: "", roundId: "", status: "" }, 1);
  };

  const handlePageChange = (nextPage: number) => {
    updateUrl(filters, nextPage);
  };

  const handleRefresh = () => {
    setReloadTick((prev) => prev + 1);
  };

  const activeChip = STATUS_CHIPS.find((chip) => chip.value === filters.status);
  const scopeFilterCount = (filters.competitionId ? 1 : 0) + (filters.roundId ? 1 : 0);
  const totalLabel = viewState === "ready" ? meta.total : null;

  const announcement =
    viewState === "loading"
      ? "Đang tải danh sách bài dự thi được phân công."
      : viewState === "error"
        ? "Không tải được danh sách bài dự thi được phân công."
        : meta.total === 0
          ? filtered
            ? "Không có bài phù hợp bộ lọc."
            : "Chưa có bài được phân công."
          : `${activeChip?.label ?? "Tất cả"}: ${meta.total} bài. Trang ${meta.page} trên ${meta.totalPages}.`;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5">
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight text-text">Bài dự thi được phân công</h1>
          <p className="hidden text-sm text-muted sm:block">
            Chọn một bài để mở phiếu chấm. Bài có hạn gần nhất nên được chấm trước.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="md:hidden"
            aria-expanded={filtersOpen}
            aria-controls={filterPanelId}
            onClick={() => setFiltersOpen((prev) => !prev)}
          >
            {scopeFilterCount > 0 ? `Bộ lọc (${scopeFilterCount})` : "Bộ lọc"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={viewState === "loading" && response !== null}
            onClick={handleRefresh}
          >
            Làm mới
          </Button>
        </div>
      </header>

      <div className="flex flex-col gap-3">
        <StatusChips
          active={filters.status}
          total={totalLabel}
          onChange={handleStatusChange}
          trailing={
            filtered ? (
              <Button type="button" variant="text" size="sm" onClick={handleClearFilters}>
                Xóa bộ lọc
              </Button>
            ) : null
          }
        />

        <section
          id={filterPanelId}
          aria-label="Lọc theo cuộc thi và vòng thi"
          className={cx(
            "flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-sm md:flex md:flex-row md:items-end md:border-0 md:bg-transparent md:p-0 md:shadow-none",
            filtersOpen ? "ui-enter flex" : "hidden",
          )}
        >
          <div className="flex flex-col gap-1.5 md:w-72">
            <label htmlFor={competitionFieldId} className="text-sm font-medium text-text">
              Cuộc thi
            </label>
            <select
              id={competitionFieldId}
              className={selectClassName}
              value={filters.competitionId}
              onChange={(event) => handleCompetitionChange(event.target.value)}
            >
              <option value="">Tất cả cuộc thi</option>
              {!competitionHasSelected && (
                <option value={filters.competitionId}>Cuộc thi đã chọn</option>
              )}
              {competitions.map((comp) => (
                <option key={comp.id} value={comp.id}>
                  {comp.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1.5 md:w-72">
            <label htmlFor={roundFieldId} className="text-sm font-medium text-text">
              Vòng thi
            </label>
            <select
              id={roundFieldId}
              className={selectClassName}
              value={filters.roundId}
              onChange={(event) => handleRoundChange(event.target.value)}
            >
              <option value="">Tất cả vòng thi</option>
              {!roundHasSelected && <option value={filters.roundId}>Vòng thi đã chọn</option>}
              {visibleRounds.map((round) => (
                <option key={round.id} value={round.id}>
                  {filters.competitionId ? round.name : `${round.name} — ${round.competitionName}`}
                </option>
              ))}
            </select>
          </div>
        </section>
      </div>

      {facetError && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning-subtle px-4 py-3 text-sm text-warning"
        >
          <div className="flex items-start gap-2.5">
            <Icon name="alert" className="mt-0.5 shrink-0" />
            <p>{facetError}</p>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={handleRefresh}>
            Thử tải lại bộ lọc
          </Button>
        </div>
      )}

      {viewState === "ready" && warningCount > 0 && (
        <div className="ui-enter flex items-start gap-3 rounded-md border border-warning/40 bg-warning-subtle px-4 py-3 text-sm text-warning">
          <Icon name="alert" className="mt-0.5 shrink-0" />
          <p>
            {warningCount === 1
              ? "Một bài trên trang này có liên kết không mở được."
              : `${warningCount} bài trên trang này có liên kết không mở được.`}{" "}
            Liên kết có thể vừa chuyển riêng tư hoặc hết hạn, hãy mở thử tài liệu trước khi chấm.
          </p>
        </div>
      )}

      {viewState === "loading" && (
        <LoadingSkeleton variant="table" count={4} label="Đang tải danh sách bài được phân công" />
      )}

      {viewState === "error" && error && (
        <ErrorAlert
          message={error.body.message}
          hint={error.body.hint}
          correlationId={error.body.correlationId}
          onRetry={handleRefresh}
        />
      )}

      {viewState === "ready" && items.length === 0 && (
        <EmptyState
          title={filtered ? "Không có bài phù hợp bộ lọc" : "Chưa có bài được phân công"}
          description={
            filtered
              ? "Thử chọn trạng thái khác, hoặc bỏ lọc cuộc thi và vòng thi."
              : "Khi Ban tổ chức phân công bài dự thi cho bạn, danh sách sẽ hiện tại đây. Bạn sẽ nhận được thông báo."
          }
          action={
            filtered ? (
              <Button type="button" variant="secondary" onClick={handleClearFilters}>
                Bỏ tất cả bộ lọc
              </Button>
            ) : (
              <Button type="button" variant="secondary" onClick={handleRefresh}>
                Tải lại danh sách
              </Button>
            )
          }
        />
      )}

      {viewState === "ready" && items.length > 0 && (
        <AssignmentList items={items} nowMs={loadedAt} />
      )}

      {response !== null && meta.totalPages > 1 && (
        <PaginationControls
          meta={meta}
          ariaLabel="Phân trang danh sách bài được phân công"
          itemLabel="bài dự thi"
          loading={viewState === "loading"}
          onPageChange={handlePageChange}
        />
      )}
    </div>
  );
}

const CHIP_BASE =
  "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors duration-(--duration-fast) pointer-coarse:min-h-touch motion-safe:active:scale-[0.97]";

export function StatusChips({
  active,
  total,
  onChange,
  trailing,
}: {
  readonly active: JudgeAssignmentStatusFilter;
  /** Số bài của bộ lọc đang chọn (meta.total); null khi đang tải. */
  readonly total: number | null;
  readonly onChange: (status: JudgeAssignmentStatusFilter) => void;
  readonly trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <div
        role="group"
        aria-label="Trạng thái chấm"
        className="-mx-1 flex min-w-0 flex-1 gap-2 overflow-x-auto px-1 py-0.5"
      >
        {STATUS_CHIPS.map((chip) => {
          const selected = chip.value === active;
          return (
            <button
              key={chip.value || "ALL"}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                if (!selected) onChange(chip.value);
              }}
              className={cx(
                CHIP_BASE,
                selected
                  ? "border-primary bg-primary-subtle text-primary-hover"
                  : "border-border-control bg-surface text-text hover:border-primary hover:text-primary-hover",
              )}
            >
              {selected && <Icon name="check" />}
              {chip.label}
              {selected && total !== null && (
                <span className="tabular-nums">
                  <span aria-hidden="true"> · </span>
                  <span className="sr-only">, </span>
                  {total}
                  <span className="sr-only"> bài</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      {trailing}
    </div>
  );
}

const BADGE_TONE: Record<DeadlineTone, string> = {
  danger: "bg-danger-subtle text-danger",
  warning: "bg-warning-subtle text-warning",
  info: "bg-info-subtle text-info",
};

function DeadlineBadge({ badge }: { readonly badge: DeadlineDisplay["badge"] }) {
  if (badge === null) return null;
  return (
    <span
      className={cx(
        "inline-flex w-fit shrink-0 items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        BADGE_TONE[badge.tone],
      )}
    >
      {badge.tone !== "info" && <Icon name="clock" />}
      {badge.label}
    </span>
  );
}

function StatusCell({ row }: { readonly row: JudgeAssignmentListItem }) {
  const statusInfo = describeJudgeStatus(row.assignmentStatus);
  return (
    <div className="flex flex-col gap-1">
      <StatusBadge status={statusInfo.badgeStatus} label={statusInfo.label} />
      {row.scoreStatus === "UNLOCKED" && (
        <span className="text-xs font-medium text-warning">Ban tổ chức đã mở khóa để chấm lại</span>
      )}
    </div>
  );
}

function LinkWarning() {
  return (
    <span className="inline-flex items-start gap-1 text-sm font-medium text-warning">
      <Icon name="alert" className="mt-0.5 shrink-0" />
      Cần kiểm tra liên kết
    </span>
  );
}

function PrimaryAction({
  row,
  fullWidth = false,
}: {
  readonly row: JudgeAssignmentListItem;
  readonly fullWidth?: boolean;
}) {
  const locked = row.assignmentStatus === "LOCKED";
  return (
    <Link
      href={`/judge/assignments/${row.assignmentId}` as Route}
      className={cx(
        actionStyles(locked ? "secondary" : "primary", "sm"),
        "group whitespace-nowrap no-underline",
        fullWidth && "w-full",
      )}
    >
      {primaryActionLabel(row.assignmentStatus)}
      <span className="sr-only"> bài của {row.teamName}</span>
      {!locked && (
        <Icon
          name="arrow-right"
          className="transition-transform duration-(--duration-fast) motion-safe:group-hover:translate-x-0.5"
        />
      )}
    </Link>
  );
}

const LIST_CAPTION = "Danh sách bài dự thi được phân công cho Giám khảo";

/** Bảng trên máy tính, thẻ trên điện thoại; các hàng hiện lần lượt (ui-stagger). */
export function AssignmentList({
  items,
  nowMs,
}: {
  readonly items: readonly JudgeAssignmentListItem[];
  /** Mốc giờ lúc tải danh sách, để tính hạn còn lại. */
  readonly nowMs: number;
}) {
  return (
    <>
      <div className="hidden overflow-x-auto rounded-lg border border-border bg-surface shadow-sm md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">{LIST_CAPTION}</caption>
          <thead className="bg-surface-sunken">
            <tr>
              <th scope="col" className="px-4 py-2.5 text-sm font-semibold text-text">
                Đội dự thi
              </th>
              <th scope="col" className="px-4 py-2.5 text-sm font-semibold text-text">
                Cuộc thi và vòng
              </th>
              <th scope="col" className="px-4 py-2.5 text-sm font-semibold text-text">
                Hạn chấm
              </th>
              <th scope="col" className="px-4 py-2.5 text-sm font-semibold text-text">
                Trạng thái
              </th>
              <th scope="col" className="px-4 py-2.5">
                <span className="sr-only">Thao tác</span>
              </th>
            </tr>
          </thead>
          <tbody className="ui-stagger">
            {items.map((row) => {
              const deadline = describeDeadline(row.judgingDeadlineAt, row.assignmentStatus, nowMs);
              return (
                <tr
                  key={row.assignmentId}
                  className="border-t border-border transition-colors duration-(--duration-fast) hover:bg-surface-page"
                >
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-col gap-1">
                      <span className="font-semibold break-words text-text">{row.teamName}</span>
                      {row.linkWarning && <LinkWarning />}
                    </div>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-text">{row.roundName}</span>
                      <span className="text-sm text-muted">{row.competitionName}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-col items-start gap-1">
                      <span className="text-text tabular-nums">
                        {deadline.time ?? "Chưa đặt hạn"}
                      </span>
                      <DeadlineBadge badge={deadline.badge} />
                    </div>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <StatusCell row={row} />
                  </td>
                  <td className="px-4 py-3 text-right align-top">
                    <PrimaryAction row={row} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section aria-label={LIST_CAPTION} className="md:hidden">
        <ul className="ui-stagger flex flex-col gap-3">
          {items.map((row) => {
            const deadline = describeDeadline(row.judgingDeadlineAt, row.assignmentStatus, nowMs);
            return (
              <li
                key={row.assignmentId}
                className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 text-base font-semibold break-words text-text">
                    {row.teamName}
                  </h2>
                  <DeadlineBadge badge={deadline.badge} />
                </div>
                <p className="text-sm text-muted">
                  {row.roundName} · {row.competitionName}
                  <br />
                  <span className="tabular-nums">
                    {deadline.time ? `Hạn ${deadline.time}` : "Chưa đặt hạn chấm"}
                  </span>
                </p>
                {row.linkWarning && <LinkWarning />}
                <StatusCell row={row} />
                <PrimaryAction row={row} fullWidth />
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
