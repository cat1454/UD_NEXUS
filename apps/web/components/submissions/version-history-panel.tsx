"use client";
// Bảng lịch sử phiên bản và khôi phục phiên bản (API-32, API-33, T-074, T-112).
// - Hỗ trợ số phiên bản không liên tiếp khi hệ thống tỉa bớt bản AUTOSAVE cũ quá giới hạn 200 bản.
// - Luôn hiển thị ghi chú lưu trữ theo quyết định T-112.
// - Hộp thoại xác nhận giải thích rõ tác động (tạo bản Lưu thủ công mới, không xóa lịch sử, không đổi bản chính thức D14)
//   và bảo toàn thay đổi chưa lưu trước khi khôi phục.
import { useState } from "react";

import { Button, ConfirmDialog, ErrorAlert, Icon, LoadingSkeleton } from "@/components/ui";
import type { SubmissionVersionItem } from "@/lib/submissions/api-client";
import { VERSION_SOURCE_LABELS, formatVietnamDateTime } from "@/lib/submissions/workspace-model";

export interface VersionHistoryPanelProps {
  readonly versions: readonly SubmissionVersionItem[];
  readonly page: number;
  readonly totalPages: number;
  readonly total: number;
  readonly loading: boolean;
  readonly error: {
    readonly message: string;
    readonly hint: string;
    readonly correlationId?: string;
  } | null;
  readonly restoreFeedback: {
    readonly tone: "info" | "warning" | "danger" | "success";
    readonly message: string;
    readonly hint?: string;
  } | null;
  readonly currentVersion: number;
  readonly submittedVersion: number | null;
  readonly editable: boolean;
  readonly hasUnsavedChanges: boolean;
  readonly restoringVersion: number | null;
  readonly onPageChange: (nextPage: number) => void;
  readonly onRefresh: () => void;
  readonly onRestore: (version: number) => Promise<boolean>;
}

const SOURCE_BADGE_CLASSES: Record<"info" | "success" | "warning" | "muted", string> = {
  info: "bg-primary-subtle text-primary-hover",
  success: "bg-success-subtle text-success",
  warning: "bg-warning-subtle text-warning",
  muted: "bg-surface-sunken text-muted",
};

const FEEDBACK_CLASSES: Record<"info" | "warning" | "danger" | "success", string> = {
  info: "border-primary/35 bg-primary-subtle text-primary-hover",
  warning: "border-warning-strong/60 bg-warning-subtle text-warning",
  danger: "border-danger bg-danger-subtle text-danger",
  success: "border-success/40 bg-success-subtle text-success",
};

export function VersionHistoryPanel({
  versions,
  page,
  totalPages,
  total,
  loading,
  error,
  restoreFeedback,
  currentVersion,
  submittedVersion,
  editable,
  hasUnsavedChanges,
  restoringVersion,
  onPageChange,
  onRefresh,
  onRestore,
}: VersionHistoryPanelProps) {
  const [pendingRestore, setPendingRestore] = useState<SubmissionVersionItem | null>(null);

  async function handleConfirmRestore() {
    if (pendingRestore === null) return;
    const ok = await onRestore(pendingRestore.version);
    if (ok) {
      setPendingRestore(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs leading-relaxed text-muted">
          Chỉ giữ 200 bản tự lưu gần nhất; bản lưu thủ công và bản xung đột luôn được giữ.
        </p>
        <Button
          variant="text"
          size="sm"
          onClick={onRefresh}
          disabledReason={loading ? "Đang tải" : undefined}
          className="shrink-0"
        >
          Làm mới
        </Button>
      </div>

      {restoreFeedback !== null && (
        <div
          role={restoreFeedback.tone === "danger" ? "alert" : "status"}
          aria-live={restoreFeedback.tone === "danger" ? undefined : "polite"}
          data-testid="version-restore-feedback"
          className={`flex items-start gap-2 rounded-md border p-3 text-sm ${FEEDBACK_CLASSES[restoreFeedback.tone]}`}
        >
          <Icon
            name={
              restoreFeedback.tone === "success"
                ? "check"
                : restoreFeedback.tone === "info"
                  ? "info"
                  : "alert"
            }
            className="mt-0.5 size-4 shrink-0"
          />
          <div className="space-y-0.5">
            <p className="font-medium">{restoreFeedback.message}</p>
            {restoreFeedback.hint && <p className="text-xs opacity-90">{restoreFeedback.hint}</p>}
          </div>
        </div>
      )}

      {error !== null ? (
        <ErrorAlert
          title="Không tải được lịch sử phiên bản"
          message={error.message}
          hint={error.hint}
          correlationId={error.correlationId}
          onRetry={onRefresh}
        />
      ) : loading && versions.length === 0 ? (
        <LoadingSkeleton variant="lines" count={4} label="Đang tải lịch sử phiên bản" />
      ) : versions.length === 0 ? (
        <div className="rounded-md border border-border bg-surface-page p-4 text-sm text-muted">
          Chưa có phiên bản nào được lưu. Khi bạn chỉnh sửa hoặc bấm &ldquo;Lưu bản thủ công&rdquo;,
          các mốc lịch sử sẽ xuất hiện tại đây.
        </div>
      ) : (
        <>
          <ul
            aria-label="Danh sách phiên bản đã lưu"
            className="divide-y divide-border rounded-md border border-border bg-surface"
          >
            {versions.map((item) => {
              const sourceInfo = VERSION_SOURCE_LABELS[item.source];
              const isCurrent = item.version === currentVersion;
              const isSubmitted = submittedVersion !== null && item.version === submittedVersion;

              return (
                <li
                  key={item.version}
                  data-testid={`version-row-${item.version}`}
                  className="flex flex-col gap-2 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-sm font-semibold text-text tabular-nums">
                        #{item.version}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium ${SOURCE_BADGE_CLASSES[sourceInfo.tone]}`}
                      >
                        <Icon
                          name={
                            item.source === "OFFICIAL"
                              ? "check"
                              : item.source === "LOCAL_RECOVERY"
                                ? "alert"
                                : "dot"
                          }
                          className="size-3"
                        />
                        <span>{sourceInfo.label}</span>
                      </span>
                      {isCurrent && (
                        <span className="inline-flex items-center rounded-sm border border-primary/30 bg-primary-subtle px-1.5 py-0.5 text-xs font-medium text-primary-hover">
                          Hiện hành
                        </span>
                      )}
                      {isSubmitted && (
                        <span className="inline-flex items-center rounded-sm border border-success/30 bg-success-subtle px-1.5 py-0.5 text-xs font-medium text-success">
                          Đã nộp
                        </span>
                      )}
                    </div>

                    {!isCurrent && editable && (
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={restoringVersion === item.version}
                        disabledReason={
                          restoringVersion !== null && restoringVersion !== item.version
                            ? "Đang khôi phục phiên bản khác"
                            : undefined
                        }
                        onClick={() => setPendingRestore(item)}
                      >
                        Khôi phục
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-muted">
                    <span>{item.createdBy.fullName}</span>
                    <time dateTime={item.createdAt}>{formatVietnamDateTime(item.createdAt)}</time>
                  </div>
                </li>
              );
            })}
          </ul>

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted">
              <Button
                variant="secondary"
                size="sm"
                disabledReason={page <= 1 || loading ? "Đang ở trang đầu" : undefined}
                onClick={() => onPageChange(page - 1)}
              >
                Trang trước
              </Button>
              <span className="tabular-nums">
                Trang {page}/{totalPages} ({total} mốc)
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabledReason={page >= totalPages || loading ? "Đang ở trang cuối" : undefined}
                onClick={() => onPageChange(page + 1)}
              >
                Trang sau
              </Button>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingRestore !== null}
        onClose={() => setPendingRestore(null)}
        onConfirm={() => {
          void handleConfirmRestore();
        }}
        title={
          pendingRestore !== null
            ? `Khôi phục nội dung từ phiên bản #${pendingRestore.version}?`
            : "Khôi phục phiên bản"
        }
        description={
          pendingRestore !== null
            ? `Hệ thống sẽ tạo một phiên bản Lưu thủ công mới chứa toàn bộ nội dung của bản #${pendingRestore.version} (${VERSION_SOURCE_LABELS[pendingRestore.source].label}). Các phiên bản cũ trong lịch sử vẫn được giữ nguyên và không làm thay đổi bản đã nộp chính thức (nếu có).`
            : ""
        }
        confirmLabel={
          pendingRestore !== null
            ? `Khôi phục bản #${pendingRestore.version}`
            : "Khôi phục phiên bản"
        }
        confirmVariant="primary"
        loading={pendingRestore !== null && restoringVersion === pendingRestore.version}
      >
        {hasUnsavedChanges && (
          <div className="flex items-start gap-2 rounded-md border border-warning-strong/60 bg-warning-subtle p-3 text-sm text-warning">
            <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warning-strong" />
            <span>
              Bạn đang có thay đổi chưa lưu trong trình soạn thảo. Hệ thống sẽ tự động lưu thay đổi
              hiện tại thành một mốc riêng trước khi khôi phục để không làm mất nội dung của bạn.
            </span>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
