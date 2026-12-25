"use client";
// Tab Khiếu nại: danh sách khiếu nại chế tài và hộp thoại chấp nhận hoặc từ chối (API-126).
import { useEffect, useRef, useState } from "react";

import { formatVnDateTime } from "@/components/organizer/unit-labels";
import { PaginationControls } from "@/components/portal/pagination-controls";
import {
  Button,
  DataTable,
  Dialog,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
  type DataTableColumn,
} from "@/components/ui";
import { requestPortalJson } from "@/lib/portal/api-client";
import {
  choiceParam,
  pageParam,
  parseChoiceParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import {
  APPEAL_DECISION_OPTIONS,
  APPEAL_STATUS_FILTERS,
  appealDoneText,
  buildAppealBody,
  appealStatusBadge,
  appealsEmptyCopy,
  buildAppealsUrl,
  sanctionText,
  type AppealDecisionResult,
  type AppealStatusFilter,
  type ModerationAppeal,
} from "./admin-moderation-model";
import { FeedbackNote } from "./feedback-note";
import { FilterChips } from "./filter-chips";
import { ModerationDecisionDialog } from "./moderation-decision-dialog";
import { RefreshingRegion } from "./refreshing-region";
import { usePagedList } from "./use-paged-list";

export interface ModerationAppealsPanelProps {
  readonly pendingCount: number | undefined;
  readonly onChanged: () => void;
}

function AppealSummary({ appeal }: { readonly appeal: ModerationAppeal }) {
  return (
    <>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-muted">Quyết định xử lý</dt>
          <dd>{sanctionText(appeal.sanctionLevel)}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted">Hiệu lực đến</dt>
          <dd>
            {appeal.sanctionEndsAt === null
              ? "Không có thời hạn"
              : formatVnDateTime(appeal.sanctionEndsAt)}
          </dd>
        </div>
      </dl>
      <figure className="flex flex-col gap-2">
        <figcaption className="text-sm text-muted">Nội dung khiếu nại</figcaption>
        <blockquote className="rounded-md bg-surface-sunken p-3 break-words whitespace-pre-wrap text-text">
          {appeal.statement}
        </blockquote>
      </figure>
    </>
  );
}

const APPEAL_STATUSES = APPEAL_STATUS_FILTERS.map((option) => option.value);
const DEFAULT_STATUS: AppealStatusFilter = "PENDING";
const setPage = (page: number) => replaceUrlParams({ appealPage: pageParam(page) });

export function ModerationAppealsPanel({ pendingCount, onChanged }: ModerationAppealsPanelProps) {
  const param = useUrlParams();
  const status = parseChoiceParam(param("appealStatus"), APPEAL_STATUSES, DEFAULT_STATUS);
  const page = parsePageParam(param("appealPage"));
  const [opened, setOpened] = useState<ModerationAppeal | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [focusToken, setFocusToken] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);
  const list = usePagedList<ModerationAppeal>(buildAppealsUrl({ page, status }), setPage);

  // Chỉ đưa focus sau khi hộp thoại đã đóng: lúc còn mở, phần nền là vùng trơ và không nhận focus.
  useEffect(() => {
    if (focusToken > 0) listRef.current?.focus();
  }, [focusToken]);

  function refresh(message: string | null) {
    setOpened(null);
    setFeedback(message);
    list.reload();
    onChanged();
    setFocusToken((token) => token + 1);
  }

  const columns: readonly DataTableColumn<ModerationAppeal>[] = [
    {
      key: "statement",
      header: "Nội dung khiếu nại",
      cell: (appeal) => <span className="line-clamp-2 break-words">{appeal.statement}</span>,
    },
    {
      key: "sanction",
      header: "Quyết định xử lý",
      cell: (appeal) => sanctionText(appeal.sanctionLevel),
    },
    {
      key: "createdAt",
      header: "Gửi lúc",
      cell: (appeal) => formatVnDateTime(appeal.createdAt),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (appeal) => {
        const badge = appealStatusBadge(appeal.status);
        return <StatusBadge status={badge.status} label={badge.label} />;
      },
    },
    {
      key: "action",
      header: "Thao tác",
      cell: (appeal) => (
        <Button
          size="sm"
          variant="secondary"
          className="whitespace-nowrap"
          onClick={() => {
            setOpened(appeal);
            setFeedback(null);
          }}
        >
          {appeal.status === "PENDING" ? "Xử lý khiếu nại" : "Xem khiếu nại"}
        </Button>
      ),
    },
  ];
  const empty = appealsEmptyCopy(status);

  return (
    <>
      <div className="rounded-md border border-border bg-surface p-4 shadow-sm">
        <FilterChips
          legend="Trạng thái khiếu nại"
          options={APPEAL_STATUS_FILTERS.map((option) =>
            option.value === "PENDING" ? { ...option, count: pendingCount } : option,
          )}
          value={status}
          onChange={(next) => {
            replaceUrlParams({
              appealStatus: choiceParam(next, DEFAULT_STATUS),
              appealPage: "",
            });
            setFeedback(null);
          }}
        />
      </div>

      {feedback !== null && (
        <FeedbackNote onDismiss={() => setFeedback(null)}>{feedback}</FeedbackNote>
      )}

      <div
        ref={listRef}
        tabIndex={-1}
        role="group"
        aria-label="Danh sách khiếu nại"
        className="flex min-w-0 flex-col gap-4"
      >
        {list.error !== null ? (
          <ErrorAlert
            title="Không tải được danh sách khiếu nại"
            message={list.error.message}
            hint={list.error.hint}
            correlationId={list.error.correlationId}
            onRetry={list.reload}
            retrying={list.loading}
          />
        ) : !list.loaded ? (
          <LoadingSkeleton variant="table" count={5} label="Đang tải danh sách khiếu nại" />
        ) : (
          <RefreshingRegion refreshing={list.loading} label="Đang cập nhật danh sách">
            {list.items.length === 0 ? (
              <EmptyState headingLevel={2} title={empty.title} description={empty.description} />
            ) : (
              <DataTable
                caption="Khiếu nại quyết định xử lý"
                columns={columns}
                rows={list.items}
                rowKey={(appeal) => appeal.appealId}
              />
            )}
          </RefreshingRegion>
        )}
        {list.error === null && list.meta !== null && (
          <PaginationControls
            meta={list.meta}
            ariaLabel="Phân trang khiếu nại"
            itemLabel="khiếu nại"
            loading={list.loading}
            onPageChange={(next) => {
              setPage(next);
              setFeedback(null);
            }}
          />
        )}
      </div>

      {opened !== null && opened.status === "PENDING" && (
        <ModerationDecisionDialog
          title="Xử lý khiếu nại"
          description="Quyết định không sửa lại được và được ghi vào nhật ký hệ thống."
          legend="Quyết định"
          options={APPEAL_DECISION_OPTIONS}
          noteLabel="Lý do quyết định"
          notePlaceholder="Nêu rõ căn cứ. Chỉ Quản trị viên đọc được."
          submit={(choice, note) =>
            requestPortalJson<AppealDecisionResult>(
              `/api/v1/moderation/appeals/${opened.appealId}`,
              { method: "PATCH", body: buildAppealBody(choice, note) },
            )
          }
          onDone={(result) => refresh(appealDoneText(result))}
          onClose={() => setOpened(null)}
          onStale={() => refresh(null)}
        >
          <AppealSummary appeal={opened} />
        </ModerationDecisionDialog>
      )}
      {opened !== null && opened.status !== "PENDING" && (
        <Dialog
          open
          onClose={() => setOpened(null)}
          title="Khiếu nại đã xử lý"
          description={appealStatusBadge(opened.status).label}
        >
          <AppealSummary appeal={opened} />
        </Dialog>
      )}
    </>
  );
}
