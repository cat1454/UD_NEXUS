"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/**
 * Đưa con trỏ tới ô sai đầu tiên sau một lần gửi bị từ chối (WCAG 3.3.1). Gọi `focusInvalid` cùng lúc đặt lỗi:
 * con trỏ chỉ chuyển sau khi các ô đã được đánh dấu `aria-invalid`.
 */
export function useFocusInvalid(): {
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly focusInvalid: () => void;
} {
  const formRef = useRef<HTMLFormElement>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (attempt === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempt]);

  return { formRef, focusInvalid: useCallback(() => setAttempt((value) => value + 1), []) };
}
