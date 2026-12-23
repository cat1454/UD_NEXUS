"use client";
// Thông báo lỗi kèm hướng dẫn khắc phục (design-system.md §1, §6; 05-thiet-ke-ui.md §5.1):
// gồm huy hiệu biểu tượng, thông điệp ngắn, `hint` từ API, nút Thử lại (khi là lỗi tạm thời) và mã
// `correlationId` để người dùng báo lỗi. Mặc định `role="alert"` cho lỗi chặn thao tác.
import type { ReactNode } from "react";

import { Button } from "./button";
import { cx } from "./cx";
import { hasContent } from "./has-content";
import { Icon } from "./icons";

export interface ErrorAlertProps {
  /** Thông điệp lỗi chính (ví dụ `error.message` từ API). */
  readonly message: ReactNode;
  /** Tiêu đề ngữ cảnh ngắn phía trên thông điệp (tùy chọn). */
  readonly title?: ReactNode;
  /** Hướng dẫn khắc phục cụ thể (lấy từ trường `hint` của API). */
  readonly hint?: ReactNode;
  /** Mã tham chiếu để báo lỗi hệ thống; lấy qua `supportReference` nên lỗi 4xx không có mã. */
  readonly correlationId?: string | null;
  /** Hành động khắc phục chính đặt cạnh nút thử lại (vd. đồng ý CHAT_HISTORY). */
  readonly action?: ReactNode;
  /** Hành động thử lại cho các lỗi tạm thời (mạng, dịch vụ bận). */
  readonly onRetry?: () => void;
  readonly retryLabel?: ReactNode;
  readonly retrying?: boolean;
  /**
   * Lỗi chặn thao tác dùng `role="alert"` (mặc định). Đặt `false` cho thông báo lỗi phụ không chặn
   * luồng để dùng `role="status"` nhẹ nhàng hơn.
   */
  readonly blocking?: boolean;
  readonly className?: string;
}

export function ErrorAlert({
  message,
  title,
  hint,
  correlationId,
  action,
  onRetry,
  retryLabel = "Thử lại",
  retrying = false,
  blocking = true,
  className,
}: ErrorAlertProps) {
  const showTitle = hasContent(title);
  const showHint = hasContent(hint);
  const trimmedCorrelationId = typeof correlationId === "string" ? correlationId.trim() : "";
  const showCorrelation = trimmedCorrelationId.length > 0;

  return (
    <div
      role={blocking ? "alert" : "status"}
      aria-live={blocking ? undefined : "polite"}
      className={cx(
        "flex flex-col gap-4 rounded-md border border-danger bg-danger-subtle p-5 text-text shadow-sm",
        className,
      )}
    >
      <div className="flex items-start gap-4">
        <span
          aria-hidden="true"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-danger/25 bg-surface text-danger"
        >
          <Icon name="alert" className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {showTitle ? (
            <>
              <p className="font-semibold text-danger">{title}</p>
              <p>{message}</p>
            </>
          ) : (
            <p className="font-semibold text-danger">{message}</p>
          )}
          {showHint && <p className="text-sm text-muted">{hint}</p>}
          {showCorrelation && (
            <p className="pt-0.5 text-sm text-muted">
              Mã tham chiếu:{" "}
              <code className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-text break-all">
                {trimmedCorrelationId}
              </code>
            </p>
          )}
        </div>
      </div>
      {(action !== undefined || onRetry !== undefined) && (
        <div className="flex flex-wrap items-center gap-2 sm:pl-14">
          {action}
          {onRetry !== undefined && (
            <Button variant="secondary" size="sm" loading={retrying} onClick={onRetry}>
              {retryLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
