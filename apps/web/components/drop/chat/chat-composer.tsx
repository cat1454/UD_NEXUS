"use client";
// Ô soạn tin dùng chung: ô nhiều dòng tự cao lên (tối đa khoảng 6 dòng), Enter để gửi, Shift+Enter xuống
// dòng, không gửi khi bộ gõ tiếng Việt đang ghép chữ. Bộ đếm chỉ hiện khi gần chạm giới hạn ký tự.
import { useId, useLayoutEffect, useRef, type FormEvent, type KeyboardEvent } from "react";

import { Button } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import { CHAT_MESSAGE_MAX_LENGTH, codePointLength } from "./chat-model";

export interface ChatComposerProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onSubmit: () => void;
  /** Tên ô nhập cho trình đọc màn hình. */
  readonly label: string;
  readonly placeholder?: string;
  readonly maxLength?: number;
  readonly pending?: boolean;
  /** Lý do tạm chưa gửi được (ví dụ đang kết nối lại); vẫn cho gõ trước. */
  readonly blockedReason?: string;
  /** Lời nhắc ngắn dưới ô nhập. */
  readonly hint?: string;
}

export function ChatComposer({
  value,
  onChange,
  onSubmit,
  label,
  placeholder = "Viết tin nhắn…",
  maxLength = CHAT_MESSAGE_MAX_LENGTH,
  pending = false,
  blockedReason,
  hint,
}: ChatComposerProps) {
  const inputId = useId();
  const hintId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const length = codePointLength(value);
  const tooLong = length > maxLength;
  const canSend = !pending && !blockedReason && value.trim() !== "" && !tooLong;
  const showCounter = length >= Math.floor(maxLength * 0.8);

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 160)}px`;
  }, [value]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSend) onSubmit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (canSend) onSubmit();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-1.5">
      {blockedReason && (
        <p role="status" className="text-sm text-muted">
          {blockedReason}
        </p>
      )}
      <div className="flex items-end gap-2">
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <textarea
          ref={textareaRef}
          id={inputId}
          rows={1}
          value={value}
          readOnly={pending}
          aria-describedby={hint || showCounter ? hintId : undefined}
          aria-invalid={tooLong || undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          enterKeyHint="send"
          className={cx(
            "max-h-40 min-h-touch min-w-0 flex-1 resize-none overflow-y-auto rounded-xl border bg-surface px-3.5 py-2.5 text-base leading-normal text-text placeholder:text-muted",
            tooLong
              ? "border-2 border-danger"
              : "border-border-control hover:border-primary focus:border-primary",
          )}
        />
        <Button
          type="submit"
          loading={pending}
          aria-disabled={!canSend || undefined}
          className="shrink-0 aria-disabled:not-aria-busy:opacity-55"
        >
          {pending ? "Đang gửi" : "Gửi"}
        </Button>
      </div>
      {(hint || showCounter) && (
        <p id={hintId} className="flex flex-wrap justify-between gap-x-3 px-1 text-xs text-muted">
          {hint && <span>{hint}</span>}
          {showCounter && (
            <span className={cx("ml-auto tabular-nums", tooLong && "font-semibold text-danger")}>
              {length}/{maxLength}
              {tooLong ? " · quá giới hạn" : ""}
            </span>
          )}
        </p>
      )}
    </form>
  );
}
