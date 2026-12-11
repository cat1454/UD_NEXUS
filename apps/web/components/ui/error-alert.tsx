"use client";
// Thông báo lỗi kèm hướng dẫn khắc phục (design-system.md §1, §6; 05-thiet-ke-ui.md §5.1):
// gồm biểu tượng, thông điệp ngắn, `hint` từ API, nút Thử lại (khi là lỗi tạm thời) và mã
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
  /** Mã tương quan `correlationId` để tra cứu nhật ký khi báo lỗi cho BTC. */
  readonly correlationId?: string | null;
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
        "flex flex-col gap-3 rounded-md border border-danger bg-danger-subtle p-4 text-text",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <Icon name="alert" className="mt-1 text-danger" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {showTitle ? (
            <>
              <p className="font-semibold text-danger">{title}</p>
              <p>{message}</p>
            </>
          ) : (
            <p className="font-semibold text-danger">{message}</p>
          )}
          {showHint && <p className="text-sm text-text">{hint}</p>}
          {showCorrelation && (
            <p className="text-xs text-muted">
              Mã tham chiếu: <code className="font-mono break-all">{trimmedCorrelationId}</code>
            </p>
          )}
        </div>
      </div>
      {onRetry !== undefined && (
        <div className="pl-7">
          <Button variant="secondary" size="sm" loading={retrying} onClick={onRetry}>
            {retryLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
