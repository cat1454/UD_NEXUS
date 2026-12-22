import type { ReactNode } from "react";

import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

const SELECT_CLASS =
  "min-h-touch w-full appearance-none rounded-md border bg-surface py-2 pr-9 pl-3 text-base text-text transition-colors duration-(--duration-fast)";

/** Ô chọn có nhãn, lỗi nối bằng aria-describedby (cùng kiểu TextField). */
export function SelectField({
  id,
  label,
  value,
  onChange,
  error,
  required,
  hint,
  children,
}: {
  readonly id: string;
  readonly label: ReactNode;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
  readonly required?: boolean;
  readonly hint?: string;
  readonly children: ReactNode;
}) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [error && errorId, hint && hintId].filter(Boolean).join(" ");
  return (
    <div className="flex flex-col gap-1">
      <label className="font-medium text-text" htmlFor={id}>
        {label}
        {required && (
          <span aria-hidden="true" className="text-danger">
            {" *"}
          </span>
        )}
      </label>
      <div className="relative">
        <select
          id={id}
          required={required}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={cx(
            SELECT_CLASS,
            error ? "border-2 border-danger" : "border-border-control hover:border-primary",
          )}
        >
          {children}
        </select>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted"
        >
          ▾
        </span>
      </div>
      {hint && (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} aria-live="polite" className="flex items-start gap-1 text-sm text-danger">
          <Icon name="alert" className="mt-1" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
