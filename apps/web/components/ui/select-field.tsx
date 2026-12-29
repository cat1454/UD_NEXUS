"use client";
// Ô chọn (design-system.md §6): nhãn luôn hiển thị phía trên, viền --color-border-control (≥ 3:1),
// chữ 16 px để iOS không tự phóng to. Giao diện mũi tên và popup dùng chung từ app/select.css.
// Lỗi nằm dưới ô, nối bằng aria-describedby, viền chuyển danger kèm biểu tượng.
import { useId, type ReactNode, type SelectHTMLAttributes } from "react";

import { cx } from "./cx";
import { hasContent } from "./has-content";
import { Icon } from "./icons";

export interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> {
  readonly label: ReactNode;
  /** Gợi ý cố định dưới nhãn. */
  readonly hint?: ReactNode;
  /** Thông báo lỗi; có giá trị thì ô ở trạng thái lỗi. Nên lấy từ `message`/`hint` của API. */
  readonly error?: ReactNode;
  readonly id?: string;
  /** Lớp thêm cho riêng thẻ <select>. `className` áp cho cả khối. */
  readonly selectClassName?: string;
}

export function SelectField({
  label,
  hint,
  error,
  id,
  required,
  className,
  selectClassName,
  children,
  ...rest
}: SelectFieldProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const hintId = `${selectId}-hint`;
  const errorId = `${selectId}-error`;
  // `null`, `false` hoặc chuỗi rỗng coi như không có: không bật trạng thái lỗi với thông báo trống.
  const hasHint = hasContent(hint);
  const hasError = hasContent(error);

  const describedBy = [rest["aria-describedby"], hasHint && hintId, hasError && errorId]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={cx("flex flex-col gap-1", className)}>
      <label htmlFor={selectId} className="font-medium text-text">
        {label}
        {/* Thuộc tính required đã báo "bắt buộc" cho trình đọc màn hình; dấu * chỉ để nhìn. */}
        {required && (
          <span aria-hidden="true" className="text-danger">
            {" *"}
          </span>
        )}
      </label>
      {hasHint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
      <select
        {...rest}
        id={selectId}
        required={required}
        aria-invalid={hasError || undefined}
        aria-describedby={describedBy === "" ? undefined : describedBy}
        className={cx(
          "min-h-touch w-full rounded-md border bg-surface px-3 text-base text-text",
          "disabled:cursor-not-allowed disabled:bg-surface-sunken",
          hasError
            ? "border-2 border-danger"
            : "border-border-control enabled:hover:border-primary focus:border-primary",
          selectClassName,
        )}
      >
        {children}
      </select>
      {hasError && (
        <p id={errorId} aria-live="polite" className="flex items-start gap-1 text-sm text-danger">
          <Icon name="alert" className="mt-1" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
