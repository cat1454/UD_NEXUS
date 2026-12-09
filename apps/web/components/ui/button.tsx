"use client";
// Nút (design-system.md §6): Chính, CTA, Phụ, Nguy hiểm, Văn bản. Vùng bấm ≥ 44 px (size md, di động)
// hoặc ≥ 32 px (size sm), luôn trên mức 24×24 px của WCAG 2.2 SC 2.5.8. Focus dùng vòng chung của
// tokens.css. Loading giữ nhãn, thêm biểu tượng quay, aria-busy và khóa nhấn lặp bằng aria-disabled (nút
// vẫn giữ focus để trình đọc màn hình báo trạng thái bận). Disabled phải kèm lý do.
import { useId, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";

import { cx } from "./cx";
import { Icon } from "./icons";

export type ButtonVariant = "primary" | "cta" | "secondary" | "danger" | "text";
export type ButtonSize = "md" | "sm";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: "bg-primary text-white hover:bg-primary-hover",
  cta: "bg-cta text-white hover:bg-cta-hover",
  secondary: "border border-border-control bg-surface text-text hover:bg-surface-sunken",
  danger: "bg-danger text-white hover:brightness-95",
  text: "text-primary underline-offset-4 hover:underline",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  md: "min-h-touch px-4 text-base",
  sm: "min-h-8 px-3 text-sm",
};

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "disabled"> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /** Đang xử lý: giữ nhãn, hiện biểu tượng quay, khóa nhấn lặp. */
  readonly loading?: boolean;
  /** Lý do không bấm được; có giá trị thì nút bị khóa và lý do hiển thị ngay bên cạnh. */
  readonly disabledReason?: ReactNode;
  readonly children: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabledReason,
  type = "button",
  className,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  const reasonId = useId();
  const describedBy =
    [rest["aria-describedby"], disabledReason !== undefined && reasonId]
      .filter(Boolean)
      .join(" ") || undefined;

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    // Đang xử lý: chặn nhấn lặp (kể cả gửi form) mà không bỏ focus khỏi nút.
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }

  const button = (
    <button
      {...rest}
      type={type}
      disabled={disabledReason !== undefined}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      aria-describedby={describedBy}
      onClick={handleClick}
      className={cx(
        "inline-flex min-w-target items-center justify-center gap-2 rounded-md font-medium",
        "transition-colors duration-(--duration-fast)",
        "disabled:cursor-not-allowed disabled:opacity-60",
        loading && "cursor-progress",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
    >
      {loading && <Icon name="spinner" />}
      {children}
    </button>
  );
  if (disabledReason === undefined) return button;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {button}
      <span id={reasonId} className="text-sm text-muted">
        {disabledReason}
      </span>
    </span>
  );
}
