"use client";

import type { PageMeta } from "@ud-nexus/core";
import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";

import { actionStyles } from "@/components/ui/action-styles";
import { Button } from "@/components/ui/button";
import { computeServerOffsetMs, describeCountdown } from "@/components/ui/countdown";
import { cx } from "@/components/ui/cx";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { ErrorAlert } from "@/components/ui/error-alert";
import { Icon } from "@/components/ui/icons";
import { EmptyState, LoadingSkeleton } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { TextField } from "@/components/ui/text-field";
import { schoolVisual } from "@/lib/schools";

import { CompetitionCard } from "./competition-card";
import { useLiveRemainingSeconds } from "./use-live-countdown";
import {
  COMPETITION_SORT_OPTIONS,
  COMPETITION_STATUS_OPTIONS,
  DEADLINE_PROGRESS_WINDOW_SEC,
  DEFAULT_PORTAL_FILTERS,
  PAGE_SIZE_OPTIONS,
  buildCompetitionsApiUrl,
  buildPortalSearchParams,
  describeCompetitionStatus,
  formatDateTimeGmt7,
  formatInterSchoolText,
  hasActiveFilters,
  parseApiErrorResponse,
  parsePortalFilters,
  type CompetitionCardItem,
  type CompetitionListResponse,
  type CompetitionOrganizerUnit,
  type CompetitionPortalFilters,
  type PortalErrorInfo,
  type PortalViewMode,
} from "./portal-model";

export interface CompetitionPortalProps {
  readonly initialServerTime: string;
  /** Khách chưa đăng nhập: trạng thái "chưa có cuộc thi" mời đăng nhập và xác minh trước. */
  readonly isGuest?: boolean;
}

type FetchState =
  | { readonly kind: "loading"; readonly requestKey: string }
  | {
      readonly kind: "ready";
      readonly requestKey: string;
      readonly items: readonly CompetitionCardItem[];
      readonly meta: PageMeta;
      readonly serverTime: string;
      readonly serverOffsetMs: number;
    }
  | { readonly kind: "error"; readonly requestKey: string; readonly error: PortalErrorInfo };

export function CompetitionDeadlineCell({
  deadline,
  serverTime,
  serverOffsetMs,
}: {
  readonly deadline: string;
  readonly serverTime: string;
  readonly serverOffsetMs?: number;
}) {
  const remainingSec = useLiveRemainingSeconds(deadline, serverTime, serverOffsetMs);
  const countdown = describeCountdown(remainingSec, {
    mode: "deadline",
    warningThresholdSeconds: DEADLINE_PROGRESS_WINDOW_SEC,
    label: "Hạn đăng ký",
  });
  const isUrgent = countdown.tone === "warning" || countdown.tone === "critical";
  const textToneClass =
    countdown.tone === "critical"
      ? "inline-flex items-center gap-1 font-medium text-danger"
      : countdown.tone === "warning"
        ? "inline-flex items-center gap-1 font-medium text-warning"
        : countdown.tone === "expired"
          ? "inline-flex items-center gap-1 text-muted"
          : "inline-flex items-center gap-1 text-text";
  const iconToneClass =
    countdown.tone === "critical"
      ? "text-danger"
      : countdown.tone === "warning"
        ? "text-warning-strong"
        : "text-muted";

  return (
    <div
      data-tone={countdown.tone}
      data-milestone={countdown.milestoneKey}
      className="flex flex-col gap-1"
    >
      <span className={textToneClass}>
        <Icon
          name={countdown.tone === "expired" ? "lock" : isUrgent ? "alert" : "clock"}
          className={iconToneClass}
        />
        <span className="tabular-nums">{countdown.visualText}</span>
      </span>
      <span className="text-sm text-muted">{formatDateTimeGmt7(deadline) ?? "—"}</span>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {countdown.milestoneAnnouncement}
      </span>
    </div>
  );
}

export function CompetitionPortal({ initialServerTime, isGuest = false }: CompetitionPortalProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();

  const filters = useMemo(() => parsePortalFilters(new URLSearchParams(searchKey)), [searchKey]);

  const [keywordState, setKeywordState] = useState({
    source: filters.keyword,
    value: filters.keyword,
  });
  const keywordDraft =
    keywordState.source === filters.keyword ? keywordState.value : filters.keyword;

  const [fieldState, setFieldState] = useState({
    source: filters.field,
    value: filters.field,
  });
  const fieldDraft = fieldState.source === filters.field ? fieldState.value : filters.field;

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [fallbackServerTime] = useState(initialServerTime);
  const [fallbackServerOffsetMs] = useState(() =>
    computeServerOffsetMs(initialServerTime, Date.now()),
  );
  const apiUrl = buildCompetitionsApiUrl(filters);
  const requestKey = `${apiUrl}#${retryToken}`;
  const [fetchState, setFetchState] = useState<FetchState>({
    kind: "loading",
    requestKey: "",
  });
  const state: FetchState =
    fetchState.requestKey === requestKey ? fetchState : { kind: "loading", requestKey };

  // Lưu danh sách đơn vị & lĩnh vực đã gặp để bộ lọc không bị trống khi kết quả lọc bằng 0.
  const [knownUnits, setKnownUnits] = useState<ReadonlyMap<string, CompetitionOrganizerUnit>>(
    () => new Map(),
  );
  const [knownFields, setKnownFields] = useState<readonly string[]>([]);

  const keywordId = useId();
  const unitSelectId = useId();
  const sortSelectId = useId();
  const pageSizeSelectId = useId();
  const filterPanelId = useId();

  const navigateWithFilters = useCallback(
    (nextFilters: CompetitionPortalFilters) => {
      const nextParams = buildPortalSearchParams(nextFilters);
      const query = nextParams.toString();
      const target = (query === "" ? "/competitions" : `/competitions?${query}`) as Route;
      router.replace(target, { scroll: false });
    },
    [router],
  );

  useEffect(() => {
    const controller = new AbortController();

    async function loadCompetitions() {
      try {
        const response = await fetch(apiUrl, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });

        const serverDateHeader = response.headers.get("date");
        const parsedHeaderMs = serverDateHeader ? Date.parse(serverDateHeader) : Number.NaN;
        const resolvedServerTime = Number.isFinite(parsedHeaderMs)
          ? new Date(parsedHeaderMs).toISOString()
          : fallbackServerTime;
        const serverOffsetMs = Number.isFinite(parsedHeaderMs)
          ? computeServerOffsetMs(parsedHeaderMs, Date.now())
          : fallbackServerOffsetMs;

        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          setFetchState({
            kind: "error",
            requestKey,
            error: parseApiErrorResponse(response.status, body),
          });
          return;
        }

        const payload =
          typeof body === "object" && body !== null
            ? (body as Partial<CompetitionListResponse>)
            : null;
        const rawData: unknown = payload?.data;
        const items: readonly CompetitionCardItem[] = Array.isArray(rawData)
          ? (rawData as readonly CompetitionCardItem[])
          : [];
        const meta: PageMeta = payload?.meta ?? {
          page: filters.page,
          size: filters.size,
          total: items.length,
          totalPages: items.length === 0 ? 0 : 1,
        };

        setKnownUnits((prev) => {
          const next = new Map(prev);
          for (const item of items) {
            next.set(item.organizerUnit.id, item.organizerUnit);
          }
          return next;
        });

        setKnownFields((prev) => {
          const set = new Set(prev);
          for (const item of items) {
            if (item.field !== null && item.field.trim() !== "") {
              set.add(item.field.trim());
            }
          }
          return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
        });

        setFetchState({
          kind: "ready",
          requestKey,
          items,
          meta,
          serverTime: resolvedServerTime,
          serverOffsetMs,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setFetchState({
          kind: "error",
          requestKey,
          error: {
            message: "Không thể kết nối tới máy chủ để tải danh sách cuộc thi.",
            hint: "Kiểm tra kết nối mạng rồi bấm Thử lại.",
          },
        });
      }
    }

    void loadCompetitions();
    return () => controller.abort();
  }, [apiUrl, fallbackServerOffsetMs, fallbackServerTime, filters.page, filters.size, requestKey]);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigateWithFilters({
      ...filters,
      keyword: keywordDraft.trim(),
      page: 1,
    });
  }

  function handleFieldSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigateWithFilters({
      ...filters,
      field: fieldDraft.trim(),
      page: 1,
    });
  }

  useEffect(() => {
    const trimmed = fieldDraft.trim();
    if (trimmed === filters.field) return undefined;
    const timer = window.setTimeout(() => {
      navigateWithFilters({
        ...filters,
        field: trimmed,
        page: 1,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [fieldDraft, filters, navigateWithFilters]);

  function handleStatusSelect(status: CompetitionPortalFilters["status"]) {
    navigateWithFilters({
      ...filters,
      status,
      page: 1,
    });
  }

  function handleUnitChange(organizerUnitId: string) {
    navigateWithFilters({
      ...filters,
      organizerUnitId,
      page: 1,
    });
  }

  function handleSortChange(sort: string) {
    navigateWithFilters({
      ...filters,
      sort,
      page: 1,
    });
  }

  function handlePageChange(page: number) {
    navigateWithFilters({
      ...filters,
      page,
    });
  }

  function handlePageSizeChange(size: number) {
    navigateWithFilters({
      ...filters,
      size,
      page: 1,
    });
  }

  function handleViewChange(view: PortalViewMode) {
    navigateWithFilters({
      ...filters,
      view,
    });
  }

  function handleResetFilters() {
    setKeywordState({ source: filters.keyword, value: "" });
    setFieldState({ source: filters.field, value: "" });
    navigateWithFilters({
      ...DEFAULT_PORTAL_FILTERS,
      view: filters.view,
    });
  }

  function handleRetry() {
    setRetryToken((prev) => prev + 1);
  }

  const unitOptions = useMemo(() => {
    return Array.from(knownUnits.values()).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [knownUnits]);

  const activeFilters = hasActiveFilters(filters);

  const referenceServerTime = state.kind === "ready" ? state.serverTime : fallbackServerTime;
  const referenceServerOffsetMs =
    state.kind === "ready" ? state.serverOffsetMs : fallbackServerOffsetMs;

  const tableColumns = useMemo<readonly DataTableColumn<CompetitionCardItem>[]>(() => {
    return [
      {
        key: "title",
        header: "Cuộc thi",
        cell: (row) => (
          <div className="flex flex-col gap-1">
            <Link
              href={`/competitions/${row.slug}` as Route}
              className="font-semibold text-primary underline-offset-4 hover:text-primary-hover hover:underline"
            >
              {row.title}
            </Link>
            {row.field !== null && row.field.trim() !== "" && (
              <span className="text-sm text-muted">{row.field}</span>
            )}
          </div>
        ),
      },
      {
        key: "organizer",
        header: "Đơn vị tổ chức",
        cell: (row) => {
          const school = schoolVisual(row.organizerUnit.university.code);
          return (
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: school.color }}
              />
              <span className="font-mono text-xs font-semibold text-text">
                {row.organizerUnit.university.code}
              </span>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <span>{row.organizerUnit.name}</span>
            </span>
          );
        },
      },
      {
        key: "status",
        header: "Trạng thái",
        cell: (row) => {
          const info = describeCompetitionStatus(row.status);
          return <StatusBadge status={info.badgeStatus} label={info.label} />;
        },
      },
      {
        key: "interSchool",
        header: "Liên trường & quy mô",
        cell: (row) => formatInterSchoolText(row.interSchoolRequirement),
      },
      {
        key: "deadline",
        header: "Hạn đăng ký",
        cell: (row) => (
          <CompetitionDeadlineCell
            deadline={row.registrationDeadline}
            serverTime={referenceServerTime}
            serverOffsetMs={referenceServerOffsetMs}
          />
        ),
      },
      {
        key: "nextDrop",
        header: "Phiên ghép đội kế tiếp",
        cell: (row) => formatDateTimeGmt7(row.nextDropSessionAt) ?? "Chưa có lịch",
      },
    ];
  }, [referenceServerOffsetMs, referenceServerTime]);

  const filterSidebar = (
    <div className="flex flex-col gap-5 rounded-lg border border-border bg-surface-page/60 p-4 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-muted uppercase">Bộ lọc</h2>
        {activeFilters && (
          <Button variant="text" size="sm" onClick={handleResetFilters}>
            Xóa bộ lọc
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={unitSelectId} className="text-sm font-medium text-text">
          Đơn vị tổ chức
        </label>
        <select
          id={unitSelectId}
          value={filters.organizerUnitId}
          onChange={(event) => handleUnitChange(event.target.value)}
          className="min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary"
        >
          <option value="">Tất cả đơn vị</option>
          {filters.organizerUnitId !== "" && !knownUnits.has(filters.organizerUnitId) && (
            <option value={filters.organizerUnitId}>Đơn vị đang chọn</option>
          )}
          {unitOptions.map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.university.code} · {unit.name}
            </option>
          ))}
        </select>
      </div>

      <form onSubmit={handleFieldSubmit} className="flex flex-col gap-2">
        <TextField
          label="Lĩnh vực"
          placeholder="Ví dụ: AI & Data"
          value={fieldDraft}
          onChange={(event) => setFieldState({ source: filters.field, value: event.target.value })}
          maxLength={50}
        />
        {filters.field !== "" && (
          <div>
            <Button
              type="button"
              variant="text"
              size="sm"
              onClick={() => {
                setFieldState({ source: filters.field, value: "" });
                navigateWithFilters({ ...filters, field: "", page: 1 });
              }}
            >
              Bỏ lọc lĩnh vực
            </Button>
          </div>
        )}
        {knownFields.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1" aria-label="Gợi ý lĩnh vực">
            {knownFields.map((fieldName) => {
              const selected = filters.field.toLowerCase() === fieldName.toLowerCase();
              const nextField = selected ? "" : fieldName;
              return (
                <button
                  key={fieldName}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setFieldState({ source: nextField, value: nextField });
                    navigateWithFilters({
                      ...filters,
                      field: nextField,
                      page: 1,
                    });
                  }}
                  className={
                    selected
                      ? "min-h-target rounded-full bg-primary-subtle px-3 py-1 text-sm font-semibold text-primary-hover ring-1 ring-primary/30"
                      : "min-h-target rounded-full bg-surface-sunken px-3 py-1 text-sm text-text hover:bg-primary-subtle hover:text-primary"
                  }
                >
                  {fieldName}
                </button>
              );
            })}
          </div>
        )}
      </form>
    </div>
  );

  return (
    <div
      className={cx(
        "flex flex-col gap-5 xl:-mt-8 xl:min-h-[calc(100dvh-4rem)] xl:bg-surface xl:pt-8 xl:shadow-[0_0_0_100vmax_var(--color-surface)] xl:[clip-path:inset(0_-100vmax)]",
        isGuest ? "xl:-mb-18 xl:pb-18" : "xl:-mb-8 xl:pb-8",
      )}
    >
      <header className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Cổng thông tin cuộc thi
          </h1>
          <p className="text-sm text-muted">
            Đổi mới sáng tạo, hackathon và khởi nghiệp của Đại học Đà Nẵng (GMT+7).
          </p>
        </div>
        <form
          onSubmit={handleSearchSubmit}
          className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto lg:min-w-[24rem]"
        >
          <div className="relative flex-1">
            <label htmlFor={keywordId} className="sr-only">
              Tìm kiếm cuộc thi
            </label>
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
            >
              <circle cx="8.5" cy="8.5" r="5.5" />
              <path d="m13 13 4 4" />
            </svg>
            <input
              id={keywordId}
              type="search"
              value={keywordDraft}
              onChange={(event) =>
                setKeywordState({ source: filters.keyword, value: event.target.value })
              }
              placeholder="Tên cuộc thi hoặc đơn vị"
              maxLength={100}
              className="min-h-touch w-full rounded-md border border-border-control bg-surface pl-9 pr-3 text-base text-text placeholder:text-muted focus:border-primary"
            />
          </div>
          <Button type="submit" variant="primary" size="md" className="shrink-0">
            Tìm kiếm
          </Button>
        </form>
      </header>

      <div
        role="group"
        aria-label="Lọc theo trạng thái cuộc thi"
        className="-mx-1 flex max-w-full flex-nowrap items-center gap-5 overflow-x-auto border-b border-border px-1"
      >
        <button
          type="button"
          aria-pressed={filters.status === ""}
          onClick={() => handleStatusSelect("")}
          className={
            filters.status === ""
              ? "-mb-px min-h-touch shrink-0 whitespace-nowrap border-b-2 border-primary px-0.5 text-sm font-semibold text-text transition-colors duration-(--duration-fast)"
              : "-mb-px min-h-touch shrink-0 whitespace-nowrap border-b-2 border-transparent px-0.5 text-sm font-medium text-muted transition-colors duration-(--duration-fast) hover:text-text"
          }
        >
          Tất cả trạng thái
        </button>
        {COMPETITION_STATUS_OPTIONS.map((option) => {
          const selected = filters.status === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => handleStatusSelect(option.value)}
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

      <div className="lg:hidden">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={mobileFiltersOpen}
          aria-controls={filterPanelId}
          onClick={() => setMobileFiltersOpen((prev) => !prev)}
        >
          {mobileFiltersOpen ? "Ẩn bộ lọc" : "Bộ lọc"}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        {/* Bộ lọc chỉ render một lần: trên điện thoại ẩn cho tới khi mở, từ lg luôn hiện và dính dưới navbar. */}
        <aside
          id={filterPanelId}
          aria-label="Thanh lọc cuộc thi"
          className={
            mobileFiltersOpen
              ? "block lg:sticky lg:top-24 lg:border-r lg:border-border lg:pr-6"
              : "hidden lg:sticky lg:top-24 lg:block lg:border-r lg:border-border lg:pr-6"
          }
        >
          {filterSidebar}
        </aside>

        <section aria-label="Danh sách cuộc thi" className="flex min-w-0 flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-muted">
              {state.kind === "ready" ? `${state.meta.total} cuộc thi` : "Danh sách cuộc thi"}
            </h2>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor={sortSelectId} className="text-sm font-medium text-muted">
                  Sắp xếp
                </label>
                <select
                  id={sortSelectId}
                  value={filters.sort}
                  onChange={(event) => handleSortChange(event.target.value)}
                  className="min-h-touch rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary"
                >
                  {COMPETITION_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div
                role="group"
                aria-label="Chế độ hiển thị"
                className="inline-flex rounded-lg bg-surface-sunken p-1"
              >
                <button
                  type="button"
                  aria-pressed={filters.view === "card"}
                  onClick={() => handleViewChange("card")}
                  className={
                    filters.view === "card"
                      ? "min-h-target rounded-md bg-primary px-3 py-1 text-sm font-semibold text-white"
                      : "min-h-target rounded-md px-3 py-1 text-sm font-medium text-muted hover:text-text"
                  }
                >
                  Thẻ
                </button>
                <button
                  type="button"
                  aria-pressed={filters.view === "table"}
                  onClick={() => handleViewChange("table")}
                  className={
                    filters.view === "table"
                      ? "min-h-target rounded-md bg-primary px-3 py-1 text-sm font-semibold text-white"
                      : "min-h-target rounded-md px-3 py-1 text-sm font-medium text-muted hover:text-text"
                  }
                >
                  Bảng
                </button>
              </div>
            </div>
          </div>

          {state.kind === "loading" && (
            <LoadingSkeleton variant="card" count={3} label="Đang tải danh sách cuộc thi" />
          )}

          {state.kind === "error" && (
            <ErrorAlert
              title="Không tải được danh sách cuộc thi"
              message={state.error.message}
              hint={state.error.hint}
              correlationId={state.error.correlationId}
              onRetry={handleRetry}
            />
          )}

          {state.kind === "ready" && state.items.length === 0 && activeFilters && (
            <EmptyState
              title="Không có cuộc thi khớp bộ lọc"
              description="Thử thay đổi từ khóa tìm kiếm hoặc xóa bộ lọc để xem toàn bộ cuộc thi đang mở."
              action={
                <Button variant="secondary" onClick={handleResetFilters}>
                  Xóa bộ lọc
                </Button>
              }
            />
          )}

          {state.kind === "ready" && state.items.length === 0 && !activeFilters && (
            <EmptyState
              icon="calendar"
              title="Chưa có cuộc thi nào được công bố"
              description={
                isGuest
                  ? "Ban tổ chức các trường đang chuẩn bị. Đăng nhập và xác minh sinh viên trước để có thể đăng ký ngay khi cuộc thi đầu tiên mở."
                  : "Ban tổ chức các trường đang chuẩn bị. Cuộc thi sẽ hiện ở đây ngay khi được công bố."
              }
              action={
                <div className="flex flex-wrap gap-3">
                  {isGuest && (
                    <Link
                      href={{ pathname: "/login", query: { returnTo: "/competitions" } }}
                      prefetch={false}
                      className={actionStyles("primary")}
                    >
                      Đăng nhập và xác minh
                    </Link>
                  )}
                  <Link href="/" prefetch={false} className={actionStyles("secondary")}>
                    Về trang chủ
                  </Link>
                </div>
              }
            />
          )}

          {state.kind === "ready" && state.items.length > 0 && (
            <>
              {filters.view === "card" ? (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {state.items.map((item) => (
                    <CompetitionCard
                      key={item.id}
                      competition={item}
                      serverTime={state.serverTime}
                      serverOffsetMs={state.serverOffsetMs}
                    />
                  ))}
                </div>
              ) : (
                <DataTable
                  caption="Bảng danh sách cuộc thi"
                  hideCaption
                  columns={tableColumns}
                  rows={state.items}
                  rowKey={(row) => row.id}
                />
              )}

              <nav
                aria-label="Phân trang danh sách cuộc thi"
                className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"
              >
                <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
                  <span>
                    Trang <strong className="text-text">{state.meta.page}</strong> /{" "}
                    <strong className="text-text">{Math.max(1, state.meta.totalPages)}</strong> ·
                    Tổng {state.meta.total} cuộc thi
                  </span>
                  <div className="flex items-center gap-2">
                    <label htmlFor={pageSizeSelectId} className="text-sm text-muted">
                      Mỗi trang
                    </label>
                    <select
                      id={pageSizeSelectId}
                      value={filters.size}
                      onChange={(event) => handlePageSizeChange(Number(event.target.value))}
                      className="min-h-target rounded-md border border-border-control bg-surface px-2 text-base text-text focus:border-primary"
                    >
                      {PAGE_SIZE_OPTIONS.map((sizeOpt) => (
                        <option key={sizeOpt} value={sizeOpt}>
                          {sizeOpt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={state.meta.page <= 1}
                    aria-disabled={state.meta.page <= 1 || undefined}
                    onClick={() => handlePageChange(state.meta.page - 1)}
                    className={cx(
                      actionStyles("secondary", "sm"),
                      "disabled:cursor-not-allowed disabled:opacity-50",
                    )}
                  >
                    Trang trước
                  </button>
                  <button
                    type="button"
                    disabled={
                      state.meta.totalPages === 0 || state.meta.page >= state.meta.totalPages
                    }
                    aria-disabled={
                      state.meta.totalPages === 0 ||
                      state.meta.page >= state.meta.totalPages ||
                      undefined
                    }
                    onClick={() => handlePageChange(state.meta.page + 1)}
                    className={cx(
                      actionStyles("secondary", "sm"),
                      "disabled:cursor-not-allowed disabled:opacity-50",
                    )}
                  >
                    Trang sau
                  </button>
                </div>
              </nav>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
