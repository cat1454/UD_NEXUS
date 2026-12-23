"use client";

import type { CompetitionPhase } from "@ud-nexus/core/competition";
import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";

import { actionStyles } from "@/components/ui/action-styles";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { ErrorAlert } from "@/components/ui/error-alert";
import { EmptyState, LoadingSkeleton } from "@/components/ui/states";
import { TextField } from "@/components/ui/text-field";

import { CompetitionGroups } from "./competition-groups";
import { CompetitionList } from "./competition-list";
import { CompetitionPagination } from "./competition-pagination";
import { CompetitionPhaseTabs } from "./competition-phase-tabs";
import {
  COMPETITION_GROUP_OPTIONS,
  COMPETITION_SORT_OPTIONS,
  DEFAULT_PORTAL_FILTERS,
  buildCompetitionsApiUrl,
  buildPortalSearchParams,
  defaultSortForPhase,
  hasActiveFilters,
  parseGroupBy,
  parsePortalFilters,
  type CompetitionPortalFilters,
  type PortalViewMode,
} from "./portal-model";
import { useCompetitionList, type InitialCompetitionList } from "./use-competition-list";

export interface CompetitionPortalProps {
  readonly initialServerTime: string;
  /** Khách chưa đăng nhập: trạng thái "chưa có cuộc thi" mời đăng nhập và xác minh trước. */
  readonly isGuest?: boolean;
  /** Danh sách máy chủ đọc sẵn theo bộ lọc trên URL; bỏ trống thì trình duyệt tự tải. */
  readonly initialList?: InitialCompetitionList | undefined;
}

export function CompetitionPortal({
  initialServerTime,
  isGuest = false,
  initialList,
}: CompetitionPortalProps) {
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
  const apiUrl = buildCompetitionsApiUrl(filters);
  const { state, knownUnits, knownFields, retry } = useCompetitionList(apiUrl, {
    page: filters.page,
    size: filters.size,
    initialServerTime,
    initialList,
  });

  const keywordId = useId();
  const unitSelectId = useId();
  const sortSelectId = useId();
  const groupSelectId = useId();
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

  function handlePhaseChange(phase: CompetitionPhase) {
    navigateWithFilters({
      ...filters,
      phase,
      status: "",
      sort: defaultSortForPhase(phase),
      page: 1,
    });
  }

  function handleGroupByChange(groupBy: string) {
    navigateWithFilters({
      ...filters,
      groupBy: parseGroupBy(groupBy),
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
      phase: filters.phase,
      groupBy: filters.groupBy,
      sort: defaultSortForPhase(filters.phase),
      view: filters.view,
    });
  }

  const unitOptions = useMemo(() => {
    return Array.from(knownUnits.values()).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [knownUnits]);

  const isPast = filters.phase === "PAST";
  const activeFilters = hasActiveFilters(filters);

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

      <CompetitionPhaseTabs
        phase={filters.phase}
        status={filters.status}
        onPhaseChange={handlePhaseChange}
        onStatusChange={handleStatusSelect}
      />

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

            <div className="order-3 grid w-full grid-cols-2 gap-3 sm:order-2 sm:ml-auto sm:flex sm:w-auto sm:items-center">
              <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <label
                  htmlFor={groupSelectId}
                  className="shrink-0 whitespace-nowrap text-sm font-medium text-muted"
                >
                  Nhóm theo
                </label>
                <select
                  id={groupSelectId}
                  value={filters.groupBy}
                  onChange={(event) => handleGroupByChange(event.target.value)}
                  className="min-h-touch w-full min-w-0 sm:w-auto rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary"
                >
                  <option value="">Không nhóm</option>
                  {COMPETITION_GROUP_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                <label
                  htmlFor={sortSelectId}
                  className="shrink-0 whitespace-nowrap text-sm font-medium text-muted"
                >
                  Sắp xếp
                </label>
                <select
                  id={sortSelectId}
                  value={filters.sort}
                  onChange={(event) => handleSortChange(event.target.value)}
                  className="min-h-touch w-full min-w-0 sm:w-auto rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary"
                >
                  {COMPETITION_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div
              role="group"
              aria-label="Chế độ hiển thị"
              className="order-2 inline-flex rounded-lg sm:order-3 bg-surface-sunken p-1"
            >
              <button
                type="button"
                aria-pressed={filters.view === "card"}
                onClick={() => handleViewChange("card")}
                className={
                  filters.view === "card"
                    ? "min-h-target rounded-md bg-primary px-3 pointer-coarse:min-h-touch py-1 text-sm font-semibold text-white"
                    : "min-h-target rounded-md px-3 py-1 text-sm font-medium text-muted hover:text-text pointer-coarse:min-h-touch"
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
                    ? "min-h-target rounded-md bg-primary px-3 pointer-coarse:min-h-touch py-1 text-sm font-semibold text-white"
                    : "min-h-target rounded-md px-3 py-1 text-sm font-medium text-muted hover:text-text pointer-coarse:min-h-touch"
                }
              >
                Bảng
              </button>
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
              onRetry={retry}
            />
          )}

          {state.kind === "ready" && state.items.length === 0 && activeFilters && (
            <EmptyState
              title="Không có cuộc thi khớp bộ lọc"
              description="Thử thay đổi từ khóa tìm kiếm hoặc xóa bộ lọc để xem toàn bộ cuộc thi."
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
              title={
                isPast ? "Chưa có cuộc thi nào đã tổ chức" : "Chưa có cuộc thi nào được công bố"
              }
              description={
                isPast
                  ? "Cuộc thi sẽ chuyển vào đây sau khi ban tổ chức công bố kết quả."
                  : isGuest
                    ? "Ban tổ chức các trường đang chuẩn bị. Đăng nhập và xác minh sinh viên trước để có thể đăng ký ngay khi cuộc thi đầu tiên mở."
                    : "Ban tổ chức các trường đang chuẩn bị. Cuộc thi sẽ hiện ở đây ngay khi được công bố."
              }
              action={
                <div className="flex flex-wrap gap-3">
                  {isGuest && !isPast && (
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

          {state.kind === "ready" && state.items.length > 0 && state.groups !== null && (
            <CompetitionGroups
              key={apiUrl}
              groups={state.groups}
              filters={filters}
              initialServerTime={initialServerTime}
            />
          )}

          {state.kind === "ready" && state.items.length > 0 && state.groups === null && (
            <>
              <CompetitionList
                items={state.items}
                view={filters.view}
                isPast={isPast}
                caption="Bảng danh sách cuộc thi"
                serverTime={state.serverTime}
                serverOffsetMs={state.serverOffsetMs}
              />
              <CompetitionPagination
                label="Phân trang danh sách cuộc thi"
                meta={state.meta}
                onPageChange={handlePageChange}
                onPageSizeChange={handlePageSizeChange}
              />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
