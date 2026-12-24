"use client";
// Hàng chờ duyệt và danh sách đơn vị trực thuộc của đơn vị cấp trên (T-433, ADR-44). Mặc định mở hàng chờ,
// hồ sơ gửi trước đứng trước. Mọi quyết định đều cần lý do.
import { UNIT_AUTO_APPROVE_DAYS, UNIT_REVIEW_REMINDER_DAYS } from "@ud-nexus/core/organizer";
import { useCallback, useEffect, useId, useState } from "react";

import {
  REASON_REQUIRED_HINT,
  UNIT_REVIEW_REASON_MAX_LENGTH,
  unitDecisionCopy,
  type UnitDecision,
} from "@/components/admin/admin-units-model";
import { FeedbackNote } from "@/components/admin/feedback-note";
import { ReasonField } from "@/components/admin/reason-field";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorAlert,
  LoadingSkeleton,
  StatusBadge,
} from "@/components/ui";
import {
  ApiClientError,
  listChildUnits,
  reviewChildUnit,
  type ChildUnitItem,
  type ChildUnitPage,
} from "@/lib/organizer/portal-client";
import {
  pageParam,
  parseChoiceParam,
  parsePageParam,
  replaceUrlParams,
} from "@/lib/portal/url-params";
import { useUrlParams } from "@/lib/portal/use-url-params";

import {
  autoApproveCountdown,
  formatVnDateTime,
  unitStatusText,
  unitTypeText,
} from "./unit-labels";

type Filter = "PENDING" | "ALL";
interface PendingReview {
  readonly unit: ChildUnitItem;
  readonly decision: UnitDecision;
}

const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: "PENDING", label: "Chờ duyệt" },
  { value: "ALL", label: "Tất cả" },
];
const DECISIONS: readonly { value: UnitDecision; label: string }[] = [
  { value: "APPROVE", label: "Duyệt" },
  { value: "NEEDS_INFO", label: "Yêu cầu bổ sung" },
  { value: "REJECT", label: "Từ chối" },
];

const messageOf = (error: unknown, fallback: string) =>
  error instanceof ApiClientError ? error.message : fallback;

function ChildUnitCard({
  unit,
  onReview,
}: {
  readonly unit: ChildUnitItem;
  readonly onReview: (review: PendingReview) => void;
}) {
  return (
    <li className="flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 flex-1 text-lg font-semibold break-words text-text">{unit.name}</h2>
        <StatusBadge status={unit.status} label={unitStatusText(unit.status)} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Loại</dt>
        <dd className="text-text">{unitTypeText(unit.unitType)}</dd>
        <dt className="text-muted">Đại diện</dt>
        <dd className="break-all text-text">
          {unit.contactName} · {unit.contactEmail}
        </dd>
        <dt className="text-muted">Gửi lúc</dt>
        <dd className="text-text">{formatVnDateTime(unit.submittedAt)}</dd>
        {unit.autoApproveAt && (
          <>
            <dt className="text-muted">Tự duyệt sau</dt>
            <dd className="font-medium text-text">{autoApproveCountdown(unit.autoApproveAt)}</dd>
          </>
        )}
        {unit.reviewNote && (
          <>
            <dt className="text-muted">Ghi chú</dt>
            <dd className="break-words text-text">{unit.reviewNote}</dd>
          </>
        )}
      </dl>
      {unit.evidenceUrl && (
        <a
          className="inline-flex min-h-touch items-center self-start text-primary underline"
          href={unit.evidenceUrl}
          target="_blank"
          rel="noreferrer"
        >
          Xem minh chứng<span className="sr-only"> của {unit.name} (mở thẻ mới)</span>
        </a>
      )}
      {unit.status === "PENDING" && !unit.autoApproveAt && (
        <p className="text-sm text-muted">
          Đơn vị của bạn đang bị tạm dừng nên chưa duyệt được hồ sơ này.
        </p>
      )}
      {unit.status === "PENDING" && unit.autoApproveAt && (
        <div className="flex flex-wrap gap-2">
          {DECISIONS.map(({ value, label }) => (
            <Button
              key={value}
              size="sm"
              variant={value === "APPROVE" ? "primary" : "secondary"}
              onClick={() => onReview({ unit, decision: value })}
            >
              {label}
              <span className="sr-only"> {unit.name}</span>
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

function ReviewDialog({
  unitId,
  review,
  onClose,
  onDone,
}: {
  readonly unitId: string;
  readonly review: PendingReview;
  readonly onClose: () => void;
  readonly onDone: (message: string) => void;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = unitDecisionCopy(review.decision, review.unit.name);
  const isReasonMissing = reason.trim() === "";

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      await reviewChildUnit(unitId, review.unit.id, {
        decision: review.decision,
        reason: reason.trim(),
      });
      onDone(copy.done);
    } catch (cause) {
      setError(messageOf(cause, "Chưa gửi được quyết định. Vui lòng thử lại."));
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      closeDisabled={submitting}
      showCloseButton={false}
      className="max-w-md"
      title={copy.title}
      description={copy.consequence}
      footer={
        <>
          <Button
            variant="secondary"
            disabledReason={submitting ? "Đang gửi quyết định" : undefined}
            onClick={onClose}
          >
            Hủy
          </Button>
          <Button
            variant={copy.variant}
            loading={submitting}
            disabledReason={isReasonMissing && !submitting ? REASON_REQUIRED_HINT : undefined}
            onClick={() => void submit()}
          >
            {submitting ? copy.pendingLabel : copy.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <ErrorAlert message={error} />}
        <ReasonField
          id={reasonId}
          label={copy.reasonLabel}
          value={reason}
          onChange={setReason}
          placeholder={copy.placeholder}
          error={null}
          maxLength={UNIT_REVIEW_REASON_MAX_LENGTH}
          disabled={submitting}
        />
      </div>
    </Dialog>
  );
}

const FILTER_VALUES = FILTERS.map(({ value }) => value);
const DEFAULT_FILTER: Filter = "PENDING";

export function ChildUnitsView({ unitId }: { readonly unitId: string }) {
  const param = useUrlParams();
  const filter = parseChoiceParam(param("status"), FILTER_VALUES, DEFAULT_FILTER);
  const page = parsePageParam(param("page"));
  const [result, setResult] = useState<ChildUnitPage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [review, setReview] = useState<PendingReview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let isActive = true;
    listChildUnits(unitId, { status: filter === "ALL" ? undefined : filter, page }).then(
      (next) => {
        if (!isActive) return;
        setResult(next);
        setLoadError(null);
      },
      (error: unknown) =>
        isActive && setLoadError(messageOf(error, "Không tải được danh sách đơn vị trực thuộc.")),
    );
    return () => {
      isActive = false;
    };
  }, [unitId, filter, page, reloadToken]);

  const show = useCallback((nextFilter: Filter, nextPage: number) => {
    setResult(null);
    replaceUrlParams({
      status: nextFilter === DEFAULT_FILTER ? "" : nextFilter,
      page: pageParam(nextPage),
    });
  }, []);
  // Duyệt xong hồ sơ cuối của một trang thì trang đó trống, nên quay về trang đầu.
  const reload = () => {
    show(filter, 1);
    setReloadToken((token) => token + 1);
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-text">Đơn vị trực thuộc</h1>
        <p className="text-muted">
          Hồ sơ chờ quá {UNIT_AUTO_APPROVE_DAYS} ngày thì hệ thống tự duyệt. Bạn được nhắc một lần
          khi còn {UNIT_REVIEW_REMINDER_DAYS} ngày.
        </p>
      </header>
      <div role="group" aria-label="Lọc đơn vị" className="flex flex-wrap gap-2">
        {FILTERS.map(({ value, label }) => (
          <Button
            key={value}
            size="sm"
            variant={filter === value ? "primary" : "secondary"}
            aria-pressed={filter === value}
            onClick={() => filter !== value && show(value, 1)}
          >
            {label}
          </Button>
        ))}
      </div>
      {done && <FeedbackNote onDismiss={() => setDone(null)}>{done}</FeedbackNote>}
      {loadError !== null ? (
        <ErrorAlert message={loadError} onRetry={reload} />
      ) : result === null ? (
        <LoadingSkeleton variant="card" count={2} label="Đang tải đơn vị trực thuộc" />
      ) : result.data.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title={filter === "PENDING" ? "Không có hồ sơ chờ duyệt" : "Chưa có đơn vị trực thuộc"}
          description="Hồ sơ mới xuất hiện ở đây khi có đơn vị chọn bạn làm đơn vị quản lý."
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {result.data.map((unit) => (
            <ChildUnitCard key={unit.id} unit={unit} onReview={setReview} />
          ))}
        </ul>
      )}
      {result !== null && result.meta.totalPages > 1 && (
        <nav aria-label="Phân trang đơn vị trực thuộc" className="flex items-center gap-3">
          <Button
            variant="secondary"
            disabledReason={page <= 1 ? "Đang ở trang đầu" : undefined}
            onClick={() => show(filter, page - 1)}
          >
            Trang trước
          </Button>
          <span className="text-sm text-muted">
            Trang {page}/{result.meta.totalPages}
          </span>
          <Button
            variant="secondary"
            disabledReason={page >= result.meta.totalPages ? "Đang ở trang cuối" : undefined}
            onClick={() => show(filter, page + 1)}
          >
            Trang sau
          </Button>
        </nav>
      )}
      {review && (
        <ReviewDialog
          unitId={unitId}
          review={review}
          onClose={() => setReview(null)}
          onDone={(message) => {
            setReview(null);
            setDone(message);
            reload();
          }}
        />
      )}
    </div>
  );
}
