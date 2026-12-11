"use client";
// Hộp thoại (design-system.md §4, §6):
// - Bo 12 px (rounded-lg), đổ bóng lg, khóa focus bên trong (Tab/Shift+Tab + top-layer showModal),
//   phím Esc để đóng, khi đóng trả focus về phần tử đã mở hộp thoại.
// - Hộp thoại không thể hoàn tác (công bố kết quả, khóa điểm, xóa tài khoản) bắt buộc nhãn nút xác nhận
//   nêu rõ hậu quả cụ thể, không chấp nhận nhãn chung chung như "Đồng ý" hay "Xác nhận".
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
import { Icon } from "./icons";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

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
  if (isGenericConfirmLabel(label)) {
    throw new Error(
      `ConfirmDialog (design-system.md §6): Hộp thoại không thể hoàn tác phải dùng nhãn nút xác nhận nêu rõ hậu quả (ví dụ "Khóa bảng điểm", "Công bố kết quả"), không dùng "${label}".`,
    );
  }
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
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
  /** Phần tử nhận focus đầu tiên khi mở hộp thoại; mặc định chọn phần tử tương tác đầu tiên bên trong. */
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  /** Khóa đóng hộp thoại (Esc / bấm nền mờ / nút Đóng) khi đang xử lý thao tác ghi. */
  readonly closeDisabled?: boolean;
  readonly className?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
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

  const showDescription = hasContent(description);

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
        "fixed inset-0 z-(--z-dialog) m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto",
        "rounded-lg border border-border bg-surface p-0 text-text shadow-lg backdrop:bg-cta/50",
        className,
      )}
    >
      <div className="flex flex-col gap-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-xl text-text">
            {title}
          </h2>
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
        </div>
        {showDescription && (
          <p id={descriptionId} className="text-muted">
            {description}
          </p>
        )}
        {hasContent(children) && <div className="flex flex-col gap-3">{children}</div>}
        {hasContent(footer) && (
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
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
   * (ví dụ "Công bố kết quả vòng 1", "Khóa bảng điểm", "Yêu cầu xóa tài khoản").
   */
  readonly confirmLabel: string;
  readonly cancelLabel?: string;
  /** Hộp thoại không thể hoàn tác: hiện cảnh báo rõ ràng, ưu tiên focus nút Hủy và kiểm chặt nhãn xác nhận. */
  readonly irreversible?: boolean;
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
  confirmVariant,
  loading = false,
  children,
}: ConfirmDialogProps) {
  if (irreversible) {
    assertActionSpecificConfirmLabel(confirmLabel);
  }
  const resolvedVariant = confirmVariant ?? (irreversible ? "danger" : "primary");

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      closeDisabled={loading}
      footer={
        <>
          <Button
            variant="secondary"
            data-dialog-initial-focus={irreversible ? "" : undefined}
            onClick={onClose}
          >
            {cancelLabel}
          </Button>
          <Button variant={resolvedVariant} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {irreversible && (
        <p className="flex items-center gap-2 rounded-md border border-warning-strong bg-warning-subtle px-3 py-2 text-sm font-medium text-warning">
          <Icon name="alert" className="text-warning-strong" />
          <span>Thao tác này không thể hoàn tác sau khi thực hiện.</span>
        </p>
      )}
      {children}
    </Dialog>
  );
}
