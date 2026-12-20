"use client";
// Thông báo kết quả đặt ngay cạnh vùng vừa thao tác: role="status" để trình đọc màn hình đọc nhẹ nhàng,
// hiện bằng hiệu ứng ui-pop (tự tắt khi người dùng giảm chuyển động) và có nút đóng.
import type { ReactNode } from "react";

import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export interface FeedbackNoteProps {
  readonly children: ReactNode;
  /** Bỏ trống thì không có nút đóng (ví dụ thông báo tự mất khi thao tác tiếp). */
  readonly onDismiss?: () => void;
  readonly className?: string;
}

export function FeedbackNote({ children, onDismiss, className }: FeedbackNoteProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        "ui-pop flex items-start gap-3 rounded-lg border border-success/40 bg-success-subtle px-4 py-3 text-text",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-surface text-success"
      >
        <Icon name="check" />
      </span>
      <p className="min-w-0 flex-1 break-words">{children}</p>
      {onDismiss !== undefined && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Đóng thông báo"
          className="-my-1 -mr-2 inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted transition-colors duration-(--duration-fast) hover:bg-surface hover:text-text pointer-coarse:size-11"
        >
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}
