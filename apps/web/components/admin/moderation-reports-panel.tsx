"use client";
// Tab Báo cáo vi phạm: chip trạng thái, lọc nơi đăng, bảng hàng đợi và khung chi tiết (API-123).
import { useEffect, useId, useRef, useState } from "react";

import { formatVnDateTime } from "@/components/organizer/unit-labels";
import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import {
  pageParam,
  parseChoiceParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import {
  REPORT_STATUS_FILTERS,
  TARGET_TYPE_OPTIONS,
  buildReportsUrl,
  readEvidence,
  reportStatusBadge,
  reportsEmptyCopy,
  resolveDoneText,
  targetSource,
  type ModerationReport,
  type ReportStatusFilter,
  type TargetTypeFilter,
} from "./admin-moderation-model";
import { FeedbackNote } from "./feedback-note";
import { FilterChips } from "./filter-chips";
import { ModerationReportDetail } from "./moderation-report-detail";
import { RefreshingRegion } from "./refreshing-region";
import { usePagedList } from "./use-paged-list";

export interface ModerationReportsPanelProps {
  readonly counts: Readonly<Partial<Record<ReportStatusFilter, number>>>;
  /** Danh sách vừa đổi: cha tải lại số đếm trên tab và chip. */
  readonly onChanged: () => void;
}

const REPORT_STATUSES = REPORT_STATUS_FILTERS.map((option) => option.value);
const TARGET_TYPES: readonly TargetTypeFilter[] = [
  "",
  ...TARGET_TYPE_OPTIONS.map((option) => option.value),
];
const setPage = (page: number) => replaceUrlParams({ reportPage: pageParam(page) });

export function ModerationReportsPanel({ counts, onChanged }: ModerationReportsPanelProps) {
  const param = useUrlParams();
  const status = parseChoiceParam(param("reportStatus"), REPORT_STATUSES, "");
  const targetType = parseChoiceParam(param("reportType"), TARGET_TYPES, "");
  const page = parsePageParam(param("reportPage"));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [focusToken, setFocusToken] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const targetTypeId = useId();
  const list = usePagedList<ModerationReport>(
    buildReportsUrl({ page, status, targetType }),
    setPage,
  );
  // Lỗi hoặc đổi bộ lọc thì không giữ chi tiết của danh sách cũ.
  const selected =
    list.error === null ? list.items.find((report) => report.reportId === selectedId) : undefined;

  // Chỉ đưa focus sau khi hộp thoại đã đóng: lúc còn mở, phần nền là vùng trơ và không nhận focus.
  useEffect(() => {
    if (focusToken > 0) listRef.current?.focus();
  }, [focusToken]);

  function resetView(nextPage = 1) {
    setPage(nextPage);
    setSelectedId(null);
    setFeedback(null);
  }

  function refresh(message: string | null) {
    setSelectedId(null);
    setFeedback(message);
    list.reload();
    onChanged();
    setFocusToken((token) => token + 1);
  }

  const columns: readonly DataTableColumn<ModerationReport>[] = [
    {
      key: "content",
      header: "Nội dung",
      cell: (report) => (
        <span className="line-clamp-3 break-words xl:min-w-64">
          {readEvidence(report.evidenceSnapshot).body ?? "Không có nội dung chữ"}
        </span>
      ),
    },
    {
      key: "source",
      header: "Nguồn",
      cell: (report) => {
        const source = targetSource(report.targetType);
        return (
          <span className="flex flex-col xl:min-w-36">
            <span>{source.place}</span>
            <span className="text-sm text-muted">{source.kind}</span>
          </span>
        );
      },
    },
    { key: "count", header: "Số báo cáo", numeric: true, cell: (report) => report.reportCount },
    {
      key: "createdAt",
      header: "Báo cáo đầu tiên",
      cell: (report) => formatVnDateTime(report.createdAt),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (report) => {
        const badge = reportStatusBadge(report.status);
        return <StatusBadge status={badge.status} label={badge.label} />;
      },
    },
    {
      key: "action",
      header: "Thao tác",
      cell: (report) => (
        <Button
          size="sm"
          variant="secondary"
          className="whitespace-nowrap"
          aria-pressed={report.reportId === selected?.reportId}
          onClick={() => {
            setSelectedId(report.reportId);
            setFeedback(null);
          }}
        >
          Xem chi tiết
        </Button>
      ),
    },
  ];
  const empty = reportsEmptyCopy(status, targetType !== "");

  return (
    <>
      <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 shadow-sm 2xl:flex-row 2xl:items-start 2xl:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <FilterChips
            legend="Trạng thái báo cáo"
            options={REPORT_STATUS_FILTERS.map((option) => ({
              ...option,
              count: counts[option.value],
            }))}
            value={status}
            onChange={(next) => {
              replaceUrlParams({ reportStatus: next });
              resetView();
            }}
          />
          <p className="text-sm text-muted">
            Tất cả cần xử lý gồm nội dung tạm ẩn tự động và báo cáo đang mở.
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-1 lg:w-64">
          <label htmlFor={targetTypeId} className="font-medium text-text">
            Nguồn
          </label>
          <select
            id={targetTypeId}
            value={targetType}
            onChange={(event) => {
              replaceUrlParams({ reportType: event.target.value });
              resetView();
            }}
            className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-base text-text transition-colors duration-(--duration-fast) hover:border-primary"
          >
            <option value="">Tất cả</option>
            {TARGET_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {feedback !== null && (
        <FeedbackNote onDismiss={() => setFeedback(null)}>{feedback}</FeedbackNote>
      )}

      {/* Chi tiết nằm dưới bảng: khung nội dung không đủ rộng để đặt cạnh mà không cắt cột Thao tác. */}
      <div className="flex flex-col gap-4">
        <div
          ref={listRef}
          tabIndex={-1}
          role="group"
          aria-label="Danh sách báo cáo"
          className="flex min-w-0 flex-col gap-4"
        >
          {list.error !== null ? (
            <ErrorAlert
              title="Không tải được hàng đợi kiểm duyệt"
              message={list.error.message}
              hint={list.error.hint}
              correlationId={list.error.correlationId}
              onRetry={list.reload}
              retrying={list.loading}
            />
          ) : !list.loaded ? (
            <LoadingSkeleton variant="table" count={5} label="Đang tải hàng đợi kiểm duyệt" />
          ) : (
            <RefreshingRegion refreshing={list.loading} label="Đang cập nhật danh sách">
              {list.items.length === 0 ? (
                <EmptyState headingLevel={2} title={empty.title} description={empty.description} />
              ) : (
                <DataTable
                  caption="Nội dung bị báo cáo"
                  columns={columns}
                  rows={list.items}
                  rowKey={(report) => report.reportId}
                />
              )}
            </RefreshingRegion>
          )}
          {list.error === null && list.meta !== null && (
            <PaginationControls
              meta={list.meta}
              ariaLabel="Phân trang báo cáo"
              itemLabel="nội dung"
              loading={list.loading}
              onPageChange={resetView}
            />
          )}
        </div>
        {selected !== undefined && (
          <ModerationReportDetail
            key={selected.reportId}
            report={selected}
            onResolved={(result) => refresh(resolveDoneText(result))}
            onStale={() => refresh(null)}
          />
        )}
      </div>
    </>
  );
}
