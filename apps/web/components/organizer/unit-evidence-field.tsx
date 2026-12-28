"use client";
// Ô minh chứng của biểu mẫu đăng ký đơn vị (SC-21): tải tệp lên hoặc dán đường dẫn, chọn một cách.
import { useId, type ReactNode } from "react";

import { TextField } from "@/components/ui";

export type EvidenceMode = "file" | "link";

const MODES: readonly { readonly value: EvidenceMode; readonly label: string }[] = [
  { value: "file", label: "Tải tệp lên" },
  { value: "link", label: "Dán đường dẫn" },
];

export function UnitEvidenceField({
  label,
  mode,
  onModeChange,
  currentFileName,
  onFileChange,
  link,
  onLinkChange,
  error,
}: {
  readonly label: ReactNode;
  readonly mode: EvidenceMode;
  readonly onModeChange: (mode: EvidenceMode) => void;
  /** Tệp đã gửi trong lần trước, giữ nguyên nếu không chọn tệp mới. */
  readonly currentFileName: string | null;
  readonly onFileChange: (file: File | null) => void;
  readonly link: string;
  readonly onLinkChange: (link: string) => void;
  readonly error?: string | undefined;
}) {
  const id = useId();
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-1 font-medium text-text">
        {label}
        <span aria-hidden="true" className="text-danger">
          {" *"}
        </span>
      </legend>
      <div className="flex flex-wrap gap-x-5">
        {MODES.map(({ value, label: modeLabel }) => (
          <label key={value} className="flex min-h-touch items-center gap-2 text-text">
            <input
              type="radio"
              name={`${id}-mode`}
              checked={mode === value}
              onChange={() => onModeChange(value)}
              className="size-4 accent-primary"
            />
            {modeLabel}
          </label>
        ))}
      </div>
      {mode === "file" ? (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-file`} className="sr-only">
            Tệp minh chứng
          </label>
          <input
            id={`${id}-file`}
            type="file"
            accept="application/pdf,image/png,image/jpeg,image/webp"
            required={currentFileName === null}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
            className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface p-2 text-base"
          />
          <p id={`${id}-hint`} className="text-sm [overflow-wrap:anywhere] text-muted">
            {currentFileName !== null &&
              `Đang dùng ${currentFileName}, chọn tệp mới nếu muốn thay. `}
            Quyết định thành lập hoặc giấy giới thiệu, dạng PDF hoặc ảnh, tối đa 10 MB. Chỉ thành
            viên đơn vị và người thẩm định mở được.
          </p>
          {error && (
            <p id={`${id}-error`} role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      ) : (
        <TextField
          label="Đường dẫn minh chứng"
          type="url"
          inputMode="url"
          value={link}
          onChange={(event) => onLinkChange(event.target.value)}
          error={error}
          hint="Link Google Drive hoặc OneDrive đã mở quyền xem."
          placeholder="https://drive.google.com/…"
          required
        />
      )}
    </fieldset>
  );
}
