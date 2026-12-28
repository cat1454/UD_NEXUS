"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useId, useMemo, useRef, useState, type FormEvent } from "react";

import { actionStyles } from "@/components/ui/action-styles";
import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { ErrorAlert } from "@/components/ui/error-alert";
import { EmptyState, LoadingSkeleton } from "@/components/ui/states";
import type { CompetitionFacets } from "@/lib/competitions/portal-facets";

import { CompetitionFilters } from "./competition-filters";
import { CompetitionGroups } from "./competition-groups";
import { CompetitionList } from "./competition-list";
import { CompetitionPagination } from "./competition-pagination";
import {
  DEFAULT_PORTAL_FILTERS,
  buildCompetitionsApiUrl,
  buildPortalSearchParams,
  defaultSortForPhase,
  countActiveFilters,
  parsePortalFilters,
  type CompetitionPortalFilters,
  type PortalViewMode,
} from "./portal-model";
import { useCompetitionList, type InitialCompetitionList } from "./use-competition-list";

export interface CompetitionPortalProps {
  readonly initialServerTime: string;
  /** Khách chưa đăng nhập: trạng thái "chưa có cuộc thi" mời đăng nhập và xác minh trước. */
  readonly isGuest?: boolean;
  /** Lựa chọn của cột lọc, máy chủ đếm theo giai đoạn trên URL. */
  readonly facets: CompetitionFacets;
  /** Danh sách máy chủ đọc sẵn theo bộ lọc trên URL; bỏ trống thì trình duyệt tự tải. */
  readonly initialList?: InitialCompetitionList | undefined;
}

export function CompetitionPortal({
  initialServerTime,
  isGuest = false,
  facets,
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

  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const apiUrl = buildCompetitionsApiUrl(filters);
  const { state, retry } = useCompetitionList(apiUrl, {
    page: filters.page,
    size: filters.size,
    initialServerTime,
    initialList,
  });

  const keywordId = useId();
  const filterPanelId = useId();
  const listRef = useRef<HTMLElement>(null);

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
    // Hàng tìm kiếm dính nên có thể tìm từ giữa danh sách: đưa về đầu để kết quả mới không nằm khuất.
    const list = listRef.current;
    const barBottom = event.currentTarget.getBoundingClientRect().bottom;
    if (list !== null && list.getBoundingClientRect().top < barBottom) list.scrollIntoView();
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
    navigateWithFilters({
      ...DEFAULT_PORTAL_FILTERS,
      phase: filters.phase,
      groupBy: filters.groupBy,
      sort: defaultSortForPhase(filters.phase),
      view: filters.view,
    });
  }

  const isPast = filters.phase === "PAST";
  const filterCount = countActiveFilters(filters);
  const activeFilters = filterCount > 0;

  return (
    <div
      className={cx(
        "isolate flex flex-col gap-5 xl:-mt-8 xl:min-h-[calc(100dvh-4rem)] xl:bg-surface xl:pt-8 xl:shadow-[0_0_0_100vmax_var(--color-surface)] xl:[clip-path:inset(0_-100vmax)]",
        isGuest ? "xl:-mb-18 xl:pb-18" : "xl:-mb-8 xl:pb-8",
      )}
    >
      {/* Từ lg, ô tìm kiếm dính dưới thanh trên cùng còn tiêu đề trôi đi. `contents` để hàng tìm kiếm dính
          theo cả trang chứ không chỉ trong header; tiêu đề nằm trên nền của hàng này khi chưa cuộn. */}
      <header className="flex flex-col gap-3 lg:contents">
        <div className="flex flex-col gap-1 lg:z-2 lg:w-fit lg:max-w-[calc(100%-26rem)]">
          <h1 className="text-2xl font-semibold tracking-tight text-text sm:text-3xl">
            Cổng thông tin cuộc thi
          </h1>
          <p className="text-sm text-muted">
            Đổi mới sáng tạo, hackathon và khởi nghiệp của Đại học Đà Nẵng (GMT+7).
          </p>
        </div>
        <form
          data-search-bar=""
          onSubmit={handleSearchSubmit}
          className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:sticky lg:top-16 lg:z-1 lg:-mx-2 lg:-mt-18 lg:-mb-2 lg:w-auto lg:justify-end lg:bg-surface-page lg:px-2 lg:py-2 lg:after:pointer-events-none lg:after:absolute lg:after:inset-x-0 lg:after:top-full lg:after:h-3 lg:after:bg-linear-to-b lg:after:from-surface-page lg:after:to-transparent xl:bg-surface xl:after:from-surface"
        >
          <div className="relative flex-1 lg:max-w-[18rem]">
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

      <div className="lg:hidden">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={mobileFiltersOpen}
          aria-controls={filterPanelId}
          onClick={() => setMobileFiltersOpen((prev) => !prev)}
        >
          {mobileFiltersOpen ? "Ẩn bộ lọc" : filterCount > 0 ? `Bộ lọc (${filterCount})` : "Bộ lọc"}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        {/* Bộ lọc chỉ render một lần: trên điện thoại ẩn cho tới khi mở, từ lg luôn hiện và dính dưới hàng tìm kiếm. */}
        <aside
          id={filterPanelId}
          aria-label="Thanh lọc cuộc thi"
          className={cx(
            "lg:sticky lg:top-32 lg:block lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto lg:border-r lg:border-border lg:-ml-2 lg:pr-6 lg:pl-2",
            mobileFiltersOpen ? "block" : "hidden",
          )}
        >
          <CompetitionFilters
            filters={filters}
            facets={facets}
            onChange={navigateWithFilters}
            onReset={handleResetFilters}
          />
          <Button
            variant="primary"
            className="mt-6 w-full lg:hidden"
            onClick={() => setMobileFiltersOpen(false)}
          >
            {state.kind === "ready" ? `Xem ${state.meta.total} cuộc thi` : "Xem danh sách"}
          </Button>
        </aside>

        <section
          ref={listRef}
          aria-label="Danh sách cuộc thi"
          className="flex min-w-0 flex-col gap-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-muted">
              {state.kind === "ready" ? `${state.meta.total} cuộc thi` : "Danh sách cuộc thi"}
            </h2>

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
                    ? "min-h-target rounded-md bg-primary px-3 pointer-coarse:min-h-touch py-1 text-sm font-semibold text-white"
                    : "min-h-target rounded-md px-3 py-1 text-sm font-medium text-muted hover:text-text pointer-coarse:min-h-touch"
                }
              >
                {isGuest ? "Thẻ" : "Danh sách"}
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
                  ? "Cuộc thi sẽ chuyển vào đây sau khi Ban tổ chức công bố kết quả."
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
              isAgenda={!isGuest}
            />
          )}

          {state.kind === "ready" && state.items.length > 0 && state.groups === null && (
            <>
              <CompetitionList
                items={state.items}
                view={filters.view}
                isPast={isPast}
                isAgenda={!isGuest}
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
