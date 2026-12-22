"use client";
// Trang Kiểm duyệt (/admin/moderation, SC-38): tab Báo cáo vi phạm và Khiếu nại, nhớ tab trên đường dẫn,
// kèm số việc đang chờ. Mỗi tab tự tải danh sách khi được mở.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { requestPortalJson } from "@/lib/portal/api-client";

import {
  buildAppealsUrl,
  buildReportsUrl,
  moderationTabHref,
  type ModerationTab,
  type ReportStatusFilter,
} from "./admin-moderation-model";
import { ModerationAppealsPanel } from "./moderation-appeals-panel";
import { ModerationReportsPanel } from "./moderation-reports-panel";
import type { PagedResponse } from "./use-paged-list";

const COUNTED_REPORT_STATUSES = ["", "AUTO_HIDDEN", "OPEN"] as const;
const TABS: readonly { value: ModerationTab; label: string }[] = [
  { value: "reports", label: "Báo cáo vi phạm" },
  { value: "appeals", label: "Khiếu nại" },
];
const TAB_CLASS =
  "-mb-px inline-flex min-h-touch items-center gap-2 border-b-2 border-transparent px-4 font-medium text-muted transition-colors duration-(--duration-fast) hover:text-text aria-selected:border-primary aria-selected:text-primary";

/** Chỉ cần tổng số nên mỗi yêu cầu lấy một dòng; lỗi thì bỏ số đếm, danh sách tự báo lỗi riêng. */
async function fetchTotal(url: string): Promise<number | undefined> {
  const result = await requestPortalJson<PagedResponse<unknown>>(url);
  return result.ok ? result.data.meta.total : undefined;
}

interface Counts {
  readonly reports: Readonly<Partial<Record<ReportStatusFilter, number>>>;
  readonly pendingAppeals: number | undefined;
}

export interface AdminModerationViewProps {
  readonly initialTab?: ModerationTab;
}

export function AdminModerationView({ initialTab = "reports" }: AdminModerationViewProps = {}) {
  const [activeTab, setActiveTab] = useState<ModerationTab>(initialTab);
  const [counts, setCounts] = useState<Counts>({ reports: {}, pendingAppeals: undefined });
  const [countsToken, setCountsToken] = useState(0);
  const tabRefs = useRef<Partial<Record<ModerationTab, HTMLButtonElement | null>>>({});
  const baseId = useId();

  useEffect(() => {
    let active = true;
    void Promise.all([
      Promise.all(
        COUNTED_REPORT_STATUSES.map((status) =>
          fetchTotal(buildReportsUrl({ page: 1, size: 1, status, targetType: "" })),
        ),
      ),
      fetchTotal(buildAppealsUrl({ page: 1, size: 1, status: "PENDING" })),
    ]).then(([totals, pendingAppeals]) => {
      if (!active) return;
      setCounts({
        reports: Object.fromEntries(
          COUNTED_REPORT_STATUSES.map((status, index) => [status, totals[index]]),
        ),
        pendingAppeals,
      });
    });
    return () => {
      active = false;
    };
  }, [countsToken]);

  function selectTab(tab: ModerationTab, focus = false) {
    setActiveTab(tab);
    if (focus) tabRefs.current[tab]?.focus();
    window.history.replaceState(
      window.history.state,
      "",
      moderationTabHref(tab, {
        pathname: window.location.pathname,
        search: window.location.search,
      }),
    );
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const other = activeTab === "reports" ? "appeals" : "reports";
    selectTab(event.key === "Home" ? "reports" : event.key === "End" ? "appeals" : other, true);
  }

  const refreshCounts = () => setCountsToken((token) => token + 1);
  const waiting: Readonly<Record<ModerationTab, number | undefined>> = {
    reports: counts.reports[""],
    appeals: counts.pendingAppeals,
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="ui-enter flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-text">Kiểm duyệt</h1>
        <p className="text-muted">
          Xử lý nội dung bị báo cáo và khiếu nại chế tài. Người đăng chỉ hiện bằng bí danh; mỗi lần
          xem danh tính thật đều cần lý do và được ghi nhật ký.
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <div
          role="tablist"
          aria-label="Việc cần kiểm duyệt"
          className="flex flex-wrap gap-1 border-b border-border"
        >
          {TABS.map((tab) => {
            const count = waiting[tab.value];
            return (
              <button
                key={tab.value}
                ref={(element) => {
                  tabRefs.current[tab.value] = element;
                }}
                id={`${baseId}-${tab.value}-tab`}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.value}
                aria-controls={`${baseId}-${tab.value}-panel`}
                tabIndex={activeTab === tab.value ? 0 : -1}
                className={TAB_CLASS}
                onClick={() => selectTab(tab.value)}
                onKeyDown={handleTabKeyDown}
              >
                {tab.label}
                {count !== undefined && count > 0 && (
                  <span
                    key={count}
                    className="ui-pop inline-flex min-w-6 items-center justify-center rounded-full bg-surface-sunken px-2 text-sm text-text tabular-nums"
                  >
                    <span className="sr-only"> </span>
                    {count}
                    <span className="sr-only"> chờ</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {TABS.map((tab) => (
          <section
            key={tab.value}
            id={`${baseId}-${tab.value}-panel`}
            role="tabpanel"
            aria-labelledby={`${baseId}-${tab.value}-tab`}
            hidden={activeTab !== tab.value}
            className="flex flex-col gap-4"
          >
            {activeTab !== tab.value ? null : tab.value === "reports" ? (
              <ModerationReportsPanel counts={counts.reports} onChanged={refreshCounts} />
            ) : (
              <ModerationAppealsPanel
                pendingCount={counts.pendingAppeals}
                onChanged={refreshCounts}
              />
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
