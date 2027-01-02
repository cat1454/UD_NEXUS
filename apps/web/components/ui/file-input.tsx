"use client";
// Ô chọn tệp tiếng Việt: input gốc phủ kín để vẫn focus/nhãn được, khung hiển thị nút giả và tên tệp.
import { useState, type ChangeEvent, type InputHTMLAttributes } from "react";

import { cx } from "./cx";

export interface FileInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "className"
> {
  /** Tên tệp hiển thị; nếu bỏ qua, component tự ghi nhớ từ sự kiện onChange. */
  readonly fileName?: string | null;
}

export function FileInput({ fileName, onChange, ...rest }: FileInputProps) {
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const shownName = fileName === undefined ? selectedName : fileName;

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    if (fileName === undefined) {
      setSelectedName(event.target.files?.[0]?.name ?? null);
    }
    onChange?.(event);
  }

  return (
    <div className="relative flex min-h-touch w-full min-w-0 items-center gap-3 rounded-md border border-border-control bg-surface p-2 text-base text-text has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus">
      <input
        {...rest}
        type="file"
        onChange={handleChange}
        className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      />
      <span
        aria-hidden="true"
        className="inline-flex shrink-0 items-center rounded-md border border-border-control bg-surface-sunken px-3 py-1.5 text-sm font-medium text-text"
      >
        Chọn tệp
      </span>
      <span
        aria-hidden="true"
        className={cx("min-w-0 truncate text-sm", shownName ? "text-text" : "text-muted")}
      >
        {shownName || "Chưa chọn tệp"}
      </span>
    </div>
  );
}
