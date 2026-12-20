"use client";

import { pageQuerySchema } from "@ud-nexus/core";
import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { z } from "zod";

import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import {
  ASSIGNMENT_PAGE_SIZE,
  ASSIGNMENT_STATUS_OPTIONS,
  buildJudgeAssignmentsQuery,
  buildJudgeAssignmentsUrlParams,
  collectJudgeAssignmentFacets,
  describeAssignmentStatus,
  FACET_PAGE_SIZE,
  formatJudgingDeadline,
  hasActiveAssignmentFilters,
  mergeCompetitionOptions,
  mergeRoundOptions,
  scopeRoundOptions,
  summarizeAssignments,
  type CompetitionOption,
  type JudgeAssignmentFilters,
  type JudgeAssignmentListItem,
  type JudgeAssignmentListResponse,
  type JudgeAssignmentStatusFilter,
  type RoundOption,
} from "@/lib/judging/assignments-model";
import { fetchJudgeAssignments, JudgeScoreApiError } from "@/lib/judging/score-workspace-api";

type LoadState = "loading" | "ready" | "error";

const statusParamSchema = z.enum(["ASSIGNED", "IN_PROGRESS", "LOCKED"]);
const pageParamSchema = pageQuerySchema.pick({ page: true });

const selectClassName =
  "min-h-touch w-full rounded-md border border-border-control bg-surface px-3 py-2 text-sm text-text shadow-sm focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30";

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

  const competitionFieldId = useId();
  const roundFieldId = useId();
  const statusFieldId = useId();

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
  const summary = useMemo(() => summarizeAssignments(items), [items]);
  const warningCount = summary.linkWarnings;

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

  const columns: readonly DataTableColumn<JudgeAssignmentListItem>[] = useMemo(
    () => [
      {
        key: "team",
        header: "Đội dự thi",
        cell: (row) => (
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-text">{row.teamName}</span>
            <span className="text-sm text-muted">
              {row.competitionName} · {row.roundName}
            </span>
          </div>
        ),
      },
      {
        key: "status",
        header: "Trạng thái",
        cell: (row) => {
          const statusInfo = describeAssignmentStatus(row.assignmentStatus);
          return (
            <div className="flex flex-col gap-1">
              <StatusBadge status={statusInfo.badgeStatus} label={statusInfo.label} />
              {row.scoreStatus === "UNLOCKED" && (
                <span className="text-xs font-medium text-warning">BTC đã mở khóa để chấm lại</span>
              )}
            </div>
          );
        },
      },
      {
        key: "deadline",
        header: "Hạn chấm",
        cell: (row) => {
          const deadline = formatJudgingDeadline(row.judgingDeadlineAt, row.assignmentStatus);
          return (
            <div className="flex flex-col gap-1">
              <span
                className={
                  deadline.urgency === "overdue"
                    ? "font-medium text-danger tabular-nums"
                    : deadline.urgency === "soon"
                      ? "font-medium text-warning tabular-nums"
                      : "text-text tabular-nums"
                }
              >
                {deadline.label}
              </span>
              {deadline.urgencyLabel && (
                <span
                  className={
                    deadline.urgency === "overdue"
                      ? "text-xs font-semibold text-danger"
                      : "text-xs font-semibold text-warning"
                  }
                >
                  {deadline.urgencyLabel}
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: "linkWarning",
        header: "Liên kết",
        cell: (row) =>
          row.linkWarning ? (
            <span className="inline-flex w-fit items-center gap-1 rounded-sm bg-warning-subtle px-2 py-0.5 text-sm font-medium text-warning">
              <Icon name="alert" />
              Cần kiểm tra liên kết
            </span>
          ) : (
            <span className="inline-flex w-fit items-center gap-1 text-sm text-success">
              <Icon name="check" />
              Hợp lệ
            </span>
          ),
      },
      {
        key: "action",
        header: "Thao tác",
        cell: (row) => (
          <Link
            href={`/judge/assignments/${row.assignmentId}` as Route}
            className={actionStyles(
              row.assignmentStatus === "LOCKED" ? "secondary" : "primary",
              "sm",
            )}
          >
            {row.assignmentStatus === "LOCKED" ? "Xem bài đã khóa" : "Mở bài chấm"}
          </Link>
        ),
      },
    ],
    [],
  );

  const announcement =
    viewState === "loading"
      ? "Đang tải danh sách bài dự thi được phân công."
      : viewState === "error"
        ? "Không tải được danh sách bài dự thi được phân công."
        : meta.total === 0
          ? filtered
            ? "Không có bài phù hợp bộ lọc."
            : "Chưa có bài được phân công."
          : `Đang hiển thị trang ${meta.page} trên ${meta.totalPages}, tổng ${meta.total} bài dự thi.`;

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight text-text">Bài dự thi được phân công</h1>
          <p className="text-sm text-muted">
            Danh sách các bài dự thi hợp lệ hiện được phân công cho bạn. Chọn một bài để mở màn hình
            chấm điểm.
          </p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={handleRefresh}>
          Làm mới
        </Button>
      </header>

      <section
        aria-label="Bộ lọc bài dự thi được phân công"
        className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="flex flex-col gap-1.5">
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

          <div className="flex flex-col gap-1.5">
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

          <div className="flex flex-col gap-1.5">
            <label htmlFor={statusFieldId} className="text-sm font-medium text-text">
              Trạng thái chấm
            </label>
            <select
              id={statusFieldId}
              className={selectClassName}
              value={filters.status}
              onChange={(event) =>
                handleStatusChange(event.target.value as JudgeAssignmentStatusFilter)
              }
            >
              {ASSIGNMENT_STATUS_OPTIONS.map((option) => (
                <option key={option.value || "ALL"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-4 text-sm text-muted">
            <span>
              Tổng số:{" "}
              <strong className="font-semibold text-text tabular-nums">{meta.total}</strong> bài
            </span>
            {viewState === "ready" && items.length > 0 && (
              <>
                <span>
                  Chưa chấm:{" "}
                  <strong className="font-semibold text-text tabular-nums">
                    {summary.unassigned}
                  </strong>
                </span>
                <span>
                  Đang chấm:{" "}
                  <strong className="font-semibold text-info tabular-nums">
                    {summary.inProgress}
                  </strong>
                </span>
                <span>
                  Đã khóa:{" "}
                  <strong className="font-semibold text-success tabular-nums">
                    {summary.locked}
                  </strong>
                </span>
              </>
            )}
          </div>
          {filtered && (
            <Button type="button" variant="text" size="sm" onClick={handleClearFilters}>
              Xóa bộ lọc
            </Button>
          )}
        </div>
      </section>

      {facetError && (
        <div
          role="alert"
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
        <div
          role="status"
          className="flex items-start gap-3 rounded-md border border-warning/40 bg-warning-subtle px-4 py-3 text-sm text-warning"
        >
          <Icon name="alert" className="mt-0.5 shrink-0" />
          <p>
            Có <strong className="font-semibold tabular-nums">{warningCount}</strong> bài trên trang
            này cần kiểm tra liên kết (có thể vừa chuyển riêng tư, hết hạn hoặc chưa truy cập được).
            Vui lòng kiểm tra kỹ tài liệu trước khi chấm.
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
              ? "Thử thay đổi cuộc thi, vòng thi hoặc trạng thái để xem các bài được phân công khác."
              : "Khi Ban tổ chức phân công bài dự thi hợp lệ cho bạn, danh sách sẽ xuất hiện tại đây."
          }
          action={
            filtered ? (
              <Button type="button" variant="secondary" onClick={handleClearFilters}>
                Xóa bộ lọc
              </Button>
            ) : undefined
          }
        />
      )}

      {viewState === "ready" && items.length > 0 && (
        <DataTable
          caption="Danh sách bài dự thi được phân công cho Giám khảo"
          hideCaption
          columns={columns}
          rows={items}
          rowKey={(row) => row.assignmentId}
        />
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
