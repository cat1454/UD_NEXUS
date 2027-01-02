"use client";
// Trang Thẩm định (/admin/units, SC-36): hai tab thật (role="tablist", phím mũi tên, nhớ tab trên
// đường dẫn) có số việc đang chờ. Mỗi tab tự tải danh sách; khung trang giữ số đếm và danh sách trường.
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui";
import { requestPortalJson } from "@/lib/portal/api-client";

import { AdminOrganizerUnitsPanel } from "./admin-organizer-units-panel";
import { AdminStudentsPanel } from "./admin-students-panel";
import {
  COUNTED_UNIT_STATUSES,
  UNVERIFIED_STUDENTS_COUNT_URL,
  adminUnitsTabHref,
  unitStatusCountUrl,
  type AdminUnitsTab,
  type UnitStatusCounts,
} from "./admin-units-model";
import type { UniversitySummary } from "./university-filter";
import type { PagedResponse } from "./use-paged-list";

export interface AdminUnitsViewProps {
  readonly initialTab?: AdminUnitsTab;
}

const TAB_CLASS =
  "-mb-px inline-flex min-h-touch items-center gap-2 border-b-2 border-transparent px-4 font-medium text-muted transition-colors duration-(--duration-fast) hover:text-text aria-selected:border-primary aria-selected:text-primary";

// Số việc chờ trên tab: ô số xám trung tính (không phải huy hiệu trạng thái, không dùng màu xanh).
function PendingCount({ count }: { readonly count: number | null | undefined }) {
  if (count === null || count === undefined || count <= 0) return null;
  return (
    // Tên của tab là chữ hiển thị cộng số này (axe label-content-name-mismatch), " chờ" chỉ cho
    // trình đọc màn hình: "Hồ sơ đơn vị 3 chờ".
    <span
      key={count}
      className="ui-pop inline-flex min-w-6 items-center justify-center rounded-full bg-surface-sunken px-2 text-sm text-text tabular-nums"
    >
      <span className="sr-only"> </span>
      {count}
      <span className="sr-only"> chờ</span>
    </span>
  );
}

export function AdminUnitsView({ initialTab = "units" }: AdminUnitsViewProps = {}) {
  const [activeTab, setActiveTab] = useState<AdminUnitsTab>(initialTab);
  // Tab đã mở thì giữ nguyên bộ lọc và dữ liệu khi quay lại.
  const [visited, setVisited] = useState<readonly AdminUnitsTab[]>([initialTab]);
  const unitsTabRef = useRef<HTMLButtonElement | null>(null);
  const studentsTabRef = useRef<HTMLButtonElement | null>(null);
  const baseId = useId();
  const unitsTabId = `${baseId}-units-tab`;
  const studentsTabId = `${baseId}-students-tab`;
  const unitsPanelId = `${baseId}-units-panel`;
  const studentsPanelId = `${baseId}-students-panel`;

  const [universities, setUniversities] = useState<readonly UniversitySummary[]>([]);
  // Số đếm theo trạng thái cho chip hồ sơ và tab; null là chưa biết (lỗi hoặc đang tải).
  const [unitCounts, setUnitCounts] = useState<UnitStatusCounts>({});
  const [unverifiedCount, setUnverifiedCount] = useState<number | null>(null);
  const [countsToken, setCountsToken] = useState(0);
  const [isGranting, setIsGranting] = useState(false);

  const refreshCounts = useCallback(() => setCountsToken((token) => token + 1), []);

  useEffect(() => {
    let active = true;
    void requestPortalJson<readonly UniversitySummary[]>("/api/v1/universities").then((res) => {
      if (active && res.ok) setUniversities(res.data);
    });
    return () => {
      active = false;
    };
  }, []);

  // Số hồ sơ theo từng trạng thái (chip lọc, tab) và số tài khoản chờ xác minh; tải lại sau mỗi quyết
  // định để con số đi cùng kết quả vừa làm. Mỗi lần chỉ hỏi 1 dòng vì chỉ cần tổng số.
  useEffect(() => {
    let active = true;
    void Promise.all([
      Promise.all(
        COUNTED_UNIT_STATUSES.map((status) =>
          requestPortalJson<PagedResponse<unknown>>(unitStatusCountUrl(status)),
        ),
      ),
      requestPortalJson<PagedResponse<unknown>>(UNVERIFIED_STUDENTS_COUNT_URL),
    ]).then(([unitResults, studentsRes]) => {
      if (!active) return;
      const next: Partial<Record<(typeof COUNTED_UNIT_STATUSES)[number], number>> = {};
      COUNTED_UNIT_STATUSES.forEach((status, index) => {
        const res = unitResults[index];
        if (res?.ok) next[status] = res.data.meta.total;
      });
      setUnitCounts(next);
      setUnverifiedCount(studentsRes.ok ? studentsRes.data.meta.total : null);
    });
    return () => {
      active = false;
    };
  }, [countsToken]);

  function selectTab(tab: AdminUnitsTab, focus = false) {
    setActiveTab(tab);
    setVisited((tabs) => (tabs.includes(tab) ? tabs : [...tabs, tab]));
    if (focus) (tab === "units" ? unitsTabRef : studentsTabRef).current?.focus();
    if (typeof window !== "undefined") {
      window.history.replaceState(
        null,
        "",
        adminUnitsTabHref(tab, {
          pathname: window.location.pathname,
          search: window.location.search,
        }),
      );
    }
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    const next: AdminUnitsTab =
      event.key === "Home"
        ? "units"
        : event.key === "End"
          ? "students"
          : activeTab === "units"
            ? "students"
            : "units";
    selectTab(next, true);
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="ui-enter flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-text">Thẩm định</h1>
          {activeTab === "units" && <Button onClick={() => setIsGranting(true)}>Cấp đơn vị</Button>}
        </div>
        <p className="text-muted">
          Cấp và theo dõi đơn vị tổ chức, xác minh sinh viên dùng email cá nhân. Hồ sơ đơn vị do đơn
          vị quản lý trực tiếp duyệt.
        </p>
      </header>

      <div className="flex flex-col gap-5">
        <div
          role="tablist"
          aria-label="Việc cần thẩm định"
          className="flex flex-wrap gap-1 border-b border-border"
        >
          <button
            ref={unitsTabRef}
            id={unitsTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "units"}
            aria-controls={unitsPanelId}
            tabIndex={activeTab === "units" ? 0 : -1}
            className={TAB_CLASS}
            onClick={() => selectTab("units")}
            onKeyDown={handleTabKeyDown}
          >
            Hồ sơ đơn vị
            <PendingCount count={unitCounts.PENDING} />
          </button>
          <button
            ref={studentsTabRef}
            id={studentsTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === "students"}
            aria-controls={studentsPanelId}
            tabIndex={activeTab === "students" ? 0 : -1}
            className={TAB_CLASS}
            onClick={() => selectTab("students")}
            onKeyDown={handleTabKeyDown}
          >
            Xác minh sinh viên
            <PendingCount count={unverifiedCount} />
          </button>
        </div>

        <section
          id={unitsPanelId}
          role="tabpanel"
          aria-labelledby={unitsTabId}
          hidden={activeTab !== "units"}
          className="flex flex-col gap-4"
        >
          {visited.includes("units") && (
            <AdminOrganizerUnitsPanel
              universities={universities}
              counts={unitCounts}
              isGranting={isGranting}
              onCloseGrant={() => setIsGranting(false)}
              onChanged={refreshCounts}
            />
          )}
        </section>

        <section
          id={studentsPanelId}
          role="tabpanel"
          aria-labelledby={studentsTabId}
          hidden={activeTab !== "students"}
          className="flex flex-col gap-4"
        >
          {visited.includes("students") && (
            <AdminStudentsPanel
              universities={universities}
              unverifiedCount={unverifiedCount}
              onChanged={refreshCounts}
            />
          )}
        </section>
      </div>
    </div>
  );
}
