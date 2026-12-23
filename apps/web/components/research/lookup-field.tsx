"use client";
// Tìm và chọn GVHD, đơn vị chủ trì hoặc cộng sự theo tên (API-148, API-156, API-157).
import { useEffect, useId, useState } from "react";

import { Button, TextField } from "@/components/ui";

const SEARCH_DELAY_MS = 300;

export interface LookupOption {
  readonly id: string;
  readonly name: string;
}

interface LookupSearchProps {
  readonly label: string;
  readonly hint?: string;
  readonly emptyText: string;
  readonly actionLabel: string;
  readonly pending?: boolean;
  readonly search: (term: string, signal: AbortSignal) => Promise<readonly LookupOption[]>;
  readonly onPick: (option: LookupOption) => void;
}

/** Ô tìm kèm danh sách kết quả; `search` phải ổn định giữa các lần dựng. */
export function LookupSearch({
  label,
  hint,
  emptyText,
  actionLabel,
  pending = false,
  search,
  onPick,
}: LookupSearchProps) {
  const listId = useId();
  const [term, setTerm] = useState("");
  const [options, setOptions] = useState<readonly LookupOption[] | null>(null);
  const [failed, setFailed] = useState(false);

  const keyword = term.trim();

  useEffect(() => {
    if (keyword === "") return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      search(keyword, controller.signal).then(
        (next) => {
          if (controller.signal.aborted) return;
          setOptions(next);
          setFailed(false);
        },
        () => {
          if (!controller.signal.aborted) setFailed(true);
        },
      );
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, keyword]);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <TextField
        type="search"
        label={label}
        hint={hint}
        value={term}
        autoComplete="off"
        aria-controls={listId}
        onChange={(event) => {
          setTerm(event.target.value);
          setOptions(null);
          setFailed(false);
        }}
        onKeyDown={(event) => {
          // Enter trong ô tìm không được gửi biểu mẫu thuyết minh đang bao quanh.
          if (event.key === "Enter") event.preventDefault();
        }}
      />
      <div id={listId} aria-live="polite">
        {keyword === "" ? null : failed ? (
          <p className="text-sm text-danger">Chưa tìm được. Kiểm tra mạng rồi nhập lại tên.</p>
        ) : options === null ? (
          <p className="text-sm text-muted">Đang tìm…</p>
        ) : options.length === 0 ? (
          <p className="text-sm text-muted">{emptyText}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
            {options.map((option) => (
              <li
                key={option.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span className="min-w-0 break-words text-text">{option.name}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={pending}
                  aria-label={`${actionLabel} ${option.name}`}
                  onClick={() => onPick(option)}
                >
                  {actionLabel}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

interface LookupFieldProps extends Omit<LookupSearchProps, "onPick" | "actionLabel" | "pending"> {
  readonly value: LookupOption | null;
  readonly error?: string;
  readonly onChange: (option: LookupOption) => void;
}

/** Một lựa chọn duy nhất: hiện tên đã chọn, bấm Đổi mới mở ô tìm. */
export function LookupField({ value, error, onChange, ...searchProps }: LookupFieldProps) {
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {value !== null && !editing ? (
        <>
          <span className="font-medium text-text">{searchProps.label}</span>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-sunken px-3 py-2">
            <span className="min-w-0 break-words text-text">{value.name}</span>
            <Button
              size="sm"
              variant="secondary"
              aria-label={`Đổi ${searchProps.label.toLowerCase()}`}
              onClick={() => setEditing(true)}
            >
              Đổi
            </Button>
          </div>
        </>
      ) : (
        <LookupSearch
          {...searchProps}
          actionLabel="Chọn"
          onPick={(option) => {
            onChange(option);
            setEditing(false);
          }}
        />
      )}
      {error !== undefined && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
