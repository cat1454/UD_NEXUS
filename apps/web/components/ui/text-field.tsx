"use client";
// Ô nhập (design-system.md §6): nhãn luôn hiển thị phía trên, viền --color-border-control (≥ 3:1),
// chữ 16 px để iOS không tự phóng to. Lỗi nằm dưới ô, nối bằng aria-describedby, viền chuyển danger
// kèm biểu tượng. Có `maxLength` thì hiện bộ đếm ký tự (ô 250/300 ký tự).
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";

import { cx } from "./cx";
import { hasContent } from "./has-content";
import { Icon } from "./icons";

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  readonly label: ReactNode;
  /** Gợi ý cố định dưới nhãn. */
  readonly hint?: ReactNode;
  /** Thông báo lỗi; có giá trị thì ô ở trạng thái lỗi. Nên lấy từ `message`/`hint` của API. */
  readonly error?: ReactNode;
  readonly id?: string;
  /** Lớp thêm cho riêng ô nhập, ví dụ `font-mono` cho ô mã mời. `className` áp cho cả khối. */
  readonly inputClassName?: string;
  /** Giữ giới hạn `maxLength` nhưng không hiện bộ đếm, cho ô tìm kiếm ngắn. */
  readonly hideCounter?: boolean;
}

export function TextField({
  label,
  hint,
  error,
  id,
  maxLength,
  required,
  className,
  inputClassName,
  hideCounter = false,
  onChange,
  ...rest
}: TextFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const counterId = `${inputId}-counter`;
  // `null`, `false` hoặc chuỗi rỗng coi như không có: không bật trạng thái lỗi với thông báo trống.
  const hasHint = hasContent(hint);
  const hasError = hasContent(error);
  const hasCounter = maxLength !== undefined && !hideCounter;
  const [uncontrolledLength, setUncontrolledLength] = useState(
    String(rest.defaultValue ?? "").length,
  );
  const isControlled = rest.value !== undefined;
  // Ô do component cha điều khiển: đếm theo `value` hiện tại để không lệch khi cha đặt lại giá trị.
  const length = isControlled ? String(rest.value).length : uncontrolledLength;
  const inputRef = useRef<HTMLInputElement>(null);

  // `form.reset()` khôi phục giá trị mặc định mà không phát sự kiện input/change, nên đếm lại sau reset.
  // Sự kiện reset phát trước khi trình duyệt đặt lại giá trị. Với cú bấm thật, microtask chạy ngay sau
  // listener (vẫn trước khi đặt lại), nên đọc lại ở task kế tiếp bằng setTimeout.
  useEffect(() => {
    const form = inputRef.current?.form;
    if (isControlled || form === null || form === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function handleReset() {
      clearTimeout(timer);
      timer = setTimeout(() => setUncontrolledLength(inputRef.current?.value.length ?? 0), 0);
    }
    form.addEventListener("reset", handleReset);
    return () => {
      clearTimeout(timer);
      form.removeEventListener("reset", handleReset);
    };
  }, [isControlled]);

  const describedBy = [
    rest["aria-describedby"],
    hasHint && hintId,
    hasError && errorId,
    hasCounter && counterId,
  ]
    .filter(Boolean)
    .join(" ");

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    if (!isControlled) setUncontrolledLength(event.target.value.length);
    onChange?.(event);
  }

  return (
    <div className={cx("flex flex-col gap-1", className)}>
      <label htmlFor={inputId} className="font-medium text-text">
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
      <input
        // Email và liên kết không phải văn xuôi: trình duyệt không nên gạch chân lỗi chính tả.
        spellCheck={rest.type === "email" || rest.type === "url" ? false : undefined}
        {...rest}
        ref={inputRef}
        id={inputId}
        maxLength={maxLength}
        required={required}
        onChange={handleChange}
        aria-invalid={hasError || undefined}
        aria-describedby={describedBy === "" ? undefined : describedBy}
        className={cx(
          "min-h-touch w-full rounded-md border bg-surface px-3 text-base text-text",
          "placeholder:text-muted disabled:cursor-not-allowed disabled:bg-surface-sunken",
          hasError
            ? "border-2 border-danger"
            : "border-border-control enabled:hover:border-primary focus:border-primary",
          inputClassName,
        )}
      />
      {/* Không có gì để hiện thì không chừa khoảng trống, để nút đặt cạnh ô thẳng mép dưới. */}
      {(hasError || hasCounter) && (
        <div className="flex items-start justify-between gap-3">
          {hasError ? (
            <p
              id={errorId}
              aria-live="polite"
              className="flex items-start gap-1 text-sm text-danger"
            >
              <Icon name="alert" className="mt-1" />
              <span>{error}</span>
            </p>
          ) : (
            <span />
          )}
          {hasCounter && (
            <p id={counterId} className="shrink-0 text-sm text-muted tabular-nums">
              {length}/{maxLength} ký tự
            </p>
          )}
        </div>
      )}
    </div>
  );
}
