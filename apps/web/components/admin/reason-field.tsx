"use client";
// Ô lý do nhiều dòng có bộ đếm ký tự và dấu * khi bắt buộc, dùng chung cho các hộp thoại quyết định của Quản trị.
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export function ReasonField({
  id,
  label,
  value,
  onChange,
  placeholder,
  error,
  maxLength,
  disabled,
  required = true,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (next: string) => void;
  readonly placeholder: string;
  readonly error: string | null;
  readonly maxLength: number;
  readonly disabled?: boolean;
  /** Mặc định bắt buộc; đặt `false` khi ghi chú là tùy chọn. */
  readonly required?: boolean;
}) {
  const errorId = `${id}-error`;
  const counterId = `${id}-counter`;
  const describedBy = [error ? errorId : null, counterId].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium text-text">
        {label}
        {required && (
          <span aria-hidden="true" className="text-danger">
            {" *"}
          </span>
        )}
      </label>
      <textarea
        id={id}
        rows={4}
        required={required}
        maxLength={maxLength}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-invalid={error !== null || undefined}
        aria-describedby={describedBy}
        className={cx(
          "w-full rounded-md border bg-surface p-3 text-base text-text placeholder:text-muted",
          "disabled:cursor-not-allowed disabled:bg-surface-sunken",
          error
            ? "border-2 border-danger"
            : "border-border-control enabled:hover:border-primary focus:border-primary",
        )}
      />
      <div className="flex items-start justify-between gap-3">
        {error ? (
          <p id={errorId} aria-live="polite" className="flex items-start gap-1 text-sm text-danger">
            <Icon name="alert" className="mt-1" />
            <span>{error}</span>
          </p>
        ) : (
          <span />
        )}
        <p id={counterId} className="shrink-0 text-sm text-muted tabular-nums">
          {value.length}/{maxLength} ký tự
        </p>
      </div>
    </div>
  );
}
