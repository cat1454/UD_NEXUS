"use client";
// Hộp thoại (design-system.md §4, §6):
// - Bo góc thoáng, đổ bóng lg, khóa focus bên trong (Tab/Shift+Tab + top-layer showModal),
//   phím Esc để đóng, khi đóng trả focus về phần tử đã mở hộp thoại.
// - Hộp thoại không thể hoàn tác (công bố kết quả, khóa điểm, xóa tài khoản) có biểu tượng cảnh báo
//   nổi bật ở phần tiêu đề, mặc định focus nút Hủy và bắt buộc nhãn nút xác nhận nêu rõ hậu quả cụ thể.
import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { Button, type ButtonVariant } from "./button";
import { cx } from "./cx";
import { hasContent } from "./has-content";
import { Icon, type IconName } from "./icons";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

/**
 * Lý do khóa nút chiếm riêng một dòng phía trên các nút ở chân hộp thoại. Nhờ vậy khi lý do mất đi (vừa
 * nhập xong ô bắt buộc), các nút không dịch ngang nên không bấm nhầm sang Hủy.
 */
const REASON_FIRST = cx(
  "[&>[data-button-with-reason]]:contents",
  "[&_[data-button-reason]]:order-first [&_[data-button-reason]]:basis-full",
  "[&_[data-button-reason]]:text-end",
);

const GENERIC_CONFIRM_LABELS: ReadonlySet<string> = new Set([
  "ok",
  "okay",
  "yes",
  "submit",
  "confirm",
  "continue",
  "co",
  "có",
  "dong y",
  "đồng ý",
  "xac nhan",
  "xác nhận",
  "tiep tuc",
  "tiếp tục",
  "chap nhan",
  "chấp nhận",
  "gui",
  "gửi",
  "luu",
  "lưu",
]);

/** Kiểm tra nhãn nút có quá chung chung, không nêu rõ hậu quả đối với thao tác không thể hoàn tác. */
export function isGenericConfirmLabel(label: string): boolean {
  const normalized = label.trim().replace(/\s+/g, " ").toLowerCase();
  return normalized.length === 0 || GENERIC_CONFIRM_LABELS.has(normalized);
}

/** Chặn lập trình viên truyền nhãn mơ hồ cho hộp thoại `irreversible` (design-system.md §6). */
export function assertActionSpecificConfirmLabel(label: string): void {
  if (!isGenericConfirmLabel(label)) return;
  const message = `ConfirmDialog (design-system.md §6): Hộp thoại không thể hoàn tác phải dùng nhãn nút xác nhận nêu rõ hậu quả (ví dụ "Khóa bảng điểm", "Công bố kết quả"), không dùng "${label}".`;
  if (process.env.NODE_ENV === "production") {
    console.error(message);
    return;
  }
  throw new Error(message);
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => !element.hasAttribute("disabled") && element.tabIndex !== -1,
  );
}

export interface DialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: ReactNode;
  readonly description?: ReactNode;
  /** Huy hiệu biểu tượng đặt phía trên tiêu đề (ví dụ biểu tượng cảnh báo cho thao tác nhạy cảm). */
  readonly headerIcon?: ReactNode;
  /** Hiển thị nút Đóng ở góc trên bên phải (mặc định `true`; `ConfirmDialog` có nút Hủy nên tắt để gọn). */
  readonly showCloseButton?: boolean;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
  /** Phần tử nhận focus đầu tiên khi mở hộp thoại; mặc định chọn phần tử tương tác đầu tiên bên trong. */
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  /** Khóa đóng hộp thoại (Esc / bấm nền mờ / nút Đóng) khi đang xử lý thao tác ghi. */
  readonly closeDisabled?: boolean;
  readonly className?: string;
}

/**
 * Giữ chiều cao lớn nhất của chân hộp thoại trong lúc mở: dòng lý do mất đi thì hộp thoại không co lại,
 * các nút không nhích dọc. Đổi bề ngang (xoay máy, phóng to) thì đo lại từ đầu.
 */
function useStableFooterHeight(open: boolean) {
  const footerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const footer = footerRef.current;
    if (!open || footer === null || typeof ResizeObserver === "undefined") return undefined;
    let width = 0;
    const observer = new ResizeObserver(() => {
      if (footer.offsetWidth !== width) {
        width = footer.offsetWidth;
        footer.style.minHeight = "";
      }
      footer.style.minHeight = `${footer.offsetHeight}px`;
    });
    observer.observe(footer);
    return () => {
      observer.disconnect();
      footer.style.minHeight = "";
    };
  }, [open]);
  return footerRef;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  headerIcon,
  showCloseButton = true,
  children,
  footer,
  initialFocusRef,
  closeDisabled = false,
  className,
}: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);
  useEffect(() => {
    onCloseRef.current = onClose;
    closeDisabledRef.current = closeDisabled;
  }, [onClose, closeDisabled]);

  const footerRef = useStableFooterHeight(open);

  const showDescription = hasContent(description);
  const showHeaderIcon = hasContent(headerIcon);

  useEffect(() => {
    if (!open) return undefined;
    const dialog = dialogRef.current;
    if (dialog === null) return undefined;

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (typeof dialog.showModal === "function" && !dialog.open) {
      dialog.showModal();
    }

    const preferred =
      initialFocusRef?.current ??
      dialog.querySelector<HTMLElement>("[data-dialog-initial-focus]") ??
      getFocusableElements(dialog)[0] ??
      dialog;
    preferred.focus();

    const handleCancel = (event: Event) => {
      event.preventDefault();
      if (!closeDisabledRef.current) {
        onCloseRef.current();
      }
    };
    dialog.addEventListener("cancel", handleCancel);

    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      if (typeof dialog.close === "function" && dialog.open) {
        dialog.close();
      }
      if (opener !== null && opener.isConnected) {
        opener.focus();
      }
    };
  }, [open, initialFocusRef]);

  if (!open) return null;

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!closeDisabled) onClose();
      return;
    }
    if (event.key !== "Tab") return;

    const dialog = dialogRef.current;
    if (dialog === null) return;
    const focusables = getFocusableElements(dialog);
    if (focusables.length === 0) {
      event.preventDefault();
      dialog.focus();
      return;
    }

    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    const active = document.activeElement;

    if (event.shiftKey) {
      if (active === first || active === dialog || !dialog.contains(active)) {
        event.preventDefault();
        last.focus();
      }
      return;
    }

    if (active === last || !dialog.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (!closeDisabled && event.target === dialogRef.current) {
      onClose();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={showDescription ? descriptionId : undefined}
      onKeyDown={handleKeyDown}
      onClick={handleBackdropClick}
      className={cx(
        "fixed inset-0 z-(--z-dialog) m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain",
        "rounded-lg border border-border bg-surface p-0 text-text shadow-lg backdrop:bg-cta/50",
        className,
      )}
    >
      <div className="flex flex-col gap-5 p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-1 flex-col items-start gap-3.5">
            {showHeaderIcon && headerIcon}
            <h2 id={titleId} className="text-xl text-text">
              {title}
            </h2>
          </div>
          {showCloseButton && (
            <Button
              variant="secondary"
              size="sm"
              aria-label="Đóng hộp thoại"
              disabledReason={closeDisabled ? "Đang xử lý" : undefined}
              onClick={onClose}
            >
              <Icon name="x" />
              <span>Đóng</span>
            </Button>
          )}
        </div>
        {showDescription && (
          <p id={descriptionId} className="leading-normal text-muted">
            {description}
          </p>
        )}
        {hasContent(children) && <div className="flex flex-col gap-3">{children}</div>}
        {hasContent(footer) && (
          <div
            ref={footerRef}
            className={cx(
              "flex flex-wrap content-end items-center justify-end gap-3 pt-1",
              REASON_FIRST,
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
  readonly title: ReactNode;
  readonly description: ReactNode;
  /**
   * Nhãn nút xác nhận. Khi `irreversible = true`, bắt buộc ghi rõ hành động và hậu quả cụ thể
   * (ví dụ "Khóa bảng điểm", "Công bố kết quả vòng 1", "Yêu cầu xóa tài khoản").
   */
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  /** Hộp thoại không thể hoàn tác: hiện huy hiệu cảnh báo ở tiêu đề, ưu tiên focus nút Hủy và kiểm chặt nhãn xác nhận. */
  readonly irreversible?: boolean;
  /** Biểu tượng trên huy hiệu tiêu đề (mặc định `"alert"` khi `irreversible = true`). */
  readonly icon?: IconName;
  readonly confirmVariant?: Extract<ButtonVariant, "primary" | "cta" | "danger">;
  readonly loading?: boolean;
  readonly children?: ReactNode;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel = "Hủy",
  irreversible = false,
  icon,
  confirmVariant,
  loading = false,
  children,
}: ConfirmDialogProps) {
  if (irreversible) {
    assertActionSpecificConfirmLabel(confirmLabel);
  }
  const resolvedVariant = confirmVariant ?? (irreversible ? "danger" : "primary");
  const resolvedIcon = icon ?? (irreversible ? "alert" : undefined);

  const headerIconBadge =
    resolvedIcon !== undefined ? (
      <span
        aria-hidden="true"
        data-confirm-icon={resolvedIcon}
        className={cx(
          "inline-flex size-12 shrink-0 items-center justify-center rounded-full",
          resolvedVariant === "danger"
            ? "bg-danger-subtle text-danger"
            : resolvedIcon === "check"
              ? "bg-success-subtle text-success"
              : "bg-warning-subtle text-warning-strong",
        )}
      >
        <Icon name={resolvedIcon} className="size-6" />
      </span>
    ) : undefined;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      headerIcon={headerIconBadge}
      showCloseButton={false}
      closeDisabled={loading}
      className="max-w-md"
      footer={
        <>
          <Button
            variant="secondary"
            className="min-w-28"
            data-dialog-initial-focus={irreversible ? "" : undefined}
            disabledReason={loading ? "Đang xử lý" : undefined}
            onClick={() => {
              if (!loading) onClose();
            }}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={resolvedVariant}
            className="min-w-36"
            loading={loading}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
