"use client";
// Lỗi của một thao tác trong trang (T-512). Lỗi thoáng qua (thao tác quá nhanh, mất mạng) hiện nổi ở góc màn
// hình rồi tự ẩn, không đẩy nội dung; lỗi còn lại nằm tại chỗ bằng ErrorAlert để người dùng xử lý.
// Lỗi trong hộp thoại và lỗi tải trang dùng thẳng ErrorAlert: hộp thoại nằm trên cùng nên sẽ che thông báo nổi.
import { useEffect, useRef, useState, type FocusEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button } from "./button";
import { ErrorAlert } from "./error-alert";
import { Icon } from "./icons";

const TOAST_REGION_ID = "toast-region";
const MIN_VISIBLE_SECONDS = 8;
/** Thời gian còn lại tối thiểu sau khi rời chuột hoặc focus khỏi thông báo. */
const RESUME_SECONDS = 3;
/** Phải chờ lâu hơn thì không còn là thoáng qua: giữ thông báo tại chỗ. */
const MAX_FLOATING_WAIT_SECONDS = 60;

export interface ActionErrorValue {
  readonly message: string;
  readonly hint?: string;
  readonly correlationId?: string | null;
  readonly errorCode?: string;
  /** Tên trường mã lỗi của `lib/portal` và `lib/organizer/portal-client`. */
  readonly code?: string;
}

/**
 * Số giây phải chờ trước khi làm lại; `null` khi lỗi không phải thoáng qua. Thời gian chờ đọc từ `hint` vì máy
 * chủ luôn ghi vào đó ("Thử lại sau 42 giây."), còn nhiều lớp gọi API không giữ `retryAfterSeconds`.
 */
export function transientWaitSeconds(error: ActionErrorValue): number | null {
  const code = error.errorCode ?? error.code;
  if (code === "NETWORK_ERROR") return 0;
  if (code !== "RATE_LIMITED") return null;
  const seconds = Number(/(\d+) giây/.exec(error.hint ?? "")?.[1] ?? NaN);
  return seconds <= MAX_FLOATING_WAIT_SECONDS ? seconds : null;
}

/** Lỗi khi `fetch` không tới được máy chủ; `null` khi `cause` là lỗi khác. */
export function networkActionError(cause: unknown): ActionErrorValue | null {
  if (!(cause instanceof TypeError)) return null;
  return {
    errorCode: "NETWORK_ERROR",
    message: "Không kết nối được tới máy chủ.",
    hint: "Kiểm tra kết nối mạng rồi thử lại.",
  };
}

/** Vùng chứa thông báo nổi, đặt một lần trong khung trang và luôn có mặt để trình đọc màn hình theo dõi. */
export function ToastRegion() {
  return (
    <div
      id={TOAST_REGION_ID}
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(76px+env(safe-area-inset-bottom))] z-(--z-toast) flex flex-col gap-2 md:inset-x-auto md:top-20 md:right-4 md:bottom-auto md:w-96"
    />
  );
}

export interface ActionErrorProps {
  /** Giữ nguyên đối tượng giữa các lần render: thông báo đã đóng được nhận ra theo chính đối tượng này. */
  readonly error: ActionErrorValue | null;
  readonly title?: ReactNode;
  /** Có nút này thì lỗi mạng ở lại tại chỗ để người dùng bấm thử lại. */
  readonly onRetry?: () => void;
  readonly retryLabel?: ReactNode;
  readonly retrying?: boolean;
  readonly className?: string;
}

export function ActionError({ error, title, onRetry, className, ...retry }: ActionErrorProps) {
  const [closedError, setClosedError] = useState<ActionErrorValue | null>(null);
  // Lần thao tác mới xóa lỗi cũ, nên cùng một lỗi lặp lại vẫn hiện lần nữa.
  if (error === null && closedError !== null) setClosedError(null);
  if (error === null) return null;

  const waitSeconds = transientWaitSeconds(error);
  const isNetworkRetry = waitSeconds === 0 && onRetry !== undefined;
  const region =
    waitSeconds === null || isNetworkRetry || typeof document === "undefined"
      ? null
      : document.getElementById(TOAST_REGION_ID);
  if (waitSeconds === null || region === null) {
    return (
      <ErrorAlert
        title={title}
        message={error.message}
        hint={error.hint}
        correlationId={error.correlationId}
        onRetry={onRetry}
        className={className}
        {...retry}
      />
    );
  }
  if (closedError === error) return null;
  return createPortal(
    <ErrorToast
      message={error.message}
      hint={error.hint}
      waitSeconds={waitSeconds}
      onClose={() => setClosedError(error)}
    />,
    region,
  );
}

interface ErrorToastProps {
  readonly message: string;
  readonly hint?: string;
  readonly waitSeconds: number;
  readonly onClose: () => void;
}

function ErrorToast({ message, hint, waitSeconds, onClose }: ErrorToastProps) {
  const [waited, setWaited] = useState(0);
  const [visibleSeconds, setVisibleSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const remaining = Math.max(0, waitSeconds - waited);
  const duration = Math.max(MIN_VISIBLE_SECONDS, waitSeconds);
  const isExpired = !isPaused && visibleSeconds >= duration;

  useEffect(() => {
    const timer = setInterval(() => {
      setWaited((value) => value + 1);
      if (!isPaused) setVisibleSeconds((value) => value + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isPaused]);

  useEffect(() => {
    if (isExpired) onClose();
  }, [isExpired, onClose]);

  function resume() {
    setIsPaused(false);
    setVisibleSeconds((value) => Math.min(value, duration - RESUME_SECONDS));
  }

  function handleFocus(event: FocusEvent<HTMLDivElement>) {
    if (event.relatedTarget instanceof HTMLElement) returnFocusRef.current = event.relatedTarget;
    setIsPaused(true);
  }

  return (
    <div
      data-testid="error-toast"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={resume}
      onFocus={handleFocus}
      onBlur={resume}
      className="ui-enter pointer-events-auto flex items-start gap-3 rounded-md border border-danger bg-surface p-4 text-text shadow-lg"
    >
      <Icon name="alert" className="mt-1 size-5 shrink-0 text-danger" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-danger">{message}</p>
        {waitSeconds > 0 ? (
          <>
            {/* Trình đọc màn hình đọc thời gian chờ một lần, không đọc lại theo từng giây. */}
            <p className="sr-only">{hint}</p>
            <p aria-hidden="true" className="text-sm text-muted tabular-nums">
              {remaining > 0 ? `Thử lại sau ${remaining} giây.` : "Bạn có thể thử lại ngay."}
            </p>
          </>
        ) : (
          hint !== undefined && <p className="text-sm text-muted">{hint}</p>
        )}
      </div>
      <Button
        variant="secondary"
        size="sm"
        aria-label="Đóng thông báo"
        onClick={() => {
          returnFocusRef.current?.focus();
          onClose();
        }}
      >
        <Icon name="x" />
      </Button>
    </div>
  );
}
