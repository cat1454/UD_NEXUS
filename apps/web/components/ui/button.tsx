"use client";
// Nút (design-system.md §6): Chính, CTA, Phụ, Nguy hiểm, Văn bản. Trên thiết bị cảm ứng (pointer: coarse,
// kể cả máy tính bảng) mọi nút có vùng bấm ≥ 44×44 px bất kể bề rộng; với chuột, size md cao 44 px, size sm
// cao 32 px, luôn trên mức 24×24 px của WCAG 2.2 SC 2.5.8. Focus dùng vòng chung của
// tokens.css. Loading giữ nhãn, thêm biểu tượng quay, aria-busy và khóa nhấn lặp bằng aria-disabled (nút
// vẫn giữ focus để trình đọc màn hình báo trạng thái bận). Disabled phải kèm lý do.
import { useId, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";

import { actionStyles, disabledStyles, type ButtonSize, type ButtonVariant } from "./action-styles";
import { cx } from "./cx";
import { hasContent } from "./has-content";
import { Icon } from "./icons";

export type { ButtonSize, ButtonVariant } from "./action-styles";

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
  // `null`, `false` hoặc chuỗi rỗng coi như không có lý do: nút không bị khóa với lý do trống.
  const isDisabled = hasContent(disabledReason);
  const isAriaDisabled =
    loading || isDisabled || rest["aria-disabled"] === true || rest["aria-disabled"] === "true";
  const describedBy =
    [rest["aria-describedby"], isDisabled && reasonId].filter(Boolean).join(" ") || undefined;

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    // Đang xử lý hoặc bị vô hiệu: chặn nhấn lặp (kể cả gửi form) mà không bỏ focus khỏi nút.
    if (isAriaDisabled) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  }

  const button = (
    <button
      {...rest}
      type={type}
      disabled={isDisabled}
      aria-disabled={isAriaDisabled || undefined}
      aria-busy={loading || undefined}
      aria-describedby={describedBy}
      onClick={handleClick}
      className={cx(
        actionStyles(variant, size),
        disabledStyles,
        loading && "cursor-progress",
        className,
      )}
    >
      {loading && <Icon name="spinner" />}
      {children}
    </button>
  );
  if (!isDisabled) return button;
  return (
    <span data-button-with-reason="" className="inline-flex flex-wrap items-center gap-2">
      {button}
      <span id={reasonId} data-button-reason="" className="text-sm text-muted">
        {disabledReason}
      </span>
    </span>
  );
}
