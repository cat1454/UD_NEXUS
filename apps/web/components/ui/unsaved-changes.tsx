"use client";
// Không để mất nội dung đang nhập khi rời trang (T-509).
// - Đóng tab, tải lại, sang trang ngoài: trình duyệt hỏi bằng `beforeunload`.
// - Liên kết trong ứng dụng và nút Quay lại không kích hoạt `beforeunload`, nên hỏi bằng hộp thoại.
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { ConfirmDialog } from "./dialog";

/** Trình duyệt hỏi lại khi đóng hoặc tải lại trang lúc `hasUnsaved` trả `true`. */
export function useBeforeUnloadGuard(hasUnsaved: () => boolean): void {
  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (!hasUnsaved()) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsaved]);
}

export interface DiscardChangesDialogProps {
  readonly open: boolean;
  readonly onStay: () => void;
  readonly onDiscard: () => void;
}

export function DiscardChangesDialog({ open, onStay, onDiscard }: DiscardChangesDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      onClose={onStay}
      onConfirm={onDiscard}
      title="Bỏ nội dung chưa lưu?"
      description="Nội dung bạn vừa nhập chưa được lưu và sẽ mất nếu rời đi lúc này."
      cancelLabel="Ở lại"
      confirmLabel="Bỏ thay đổi"
      irreversible
    />
  );
}

/** Phần của Navigation API cần để chặn nút Quay lại; trình duyệt chưa hỗ trợ thì bỏ qua. */
interface TraverseEvent extends Event {
  readonly navigationType: string;
  readonly destination: { readonly key: string; readonly sameDocument: boolean };
}
interface NavigationTarget extends EventTarget {
  traverseTo(key: string): unknown;
}

/**
 * Đường dẫn trong ứng dụng mà cú bấm sẽ mở thay cho trang hiện tại; `null` khi trang vẫn được giữ (thẻ mới, tệp
 * tải về, neo trong trang) hoặc khi `beforeunload` đã lo (trang ngoài).
 */
export function leavingPath(event: MouseEvent, current: Location): Route | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = event.target instanceof Element ? event.target.closest("a") : null;
  if (anchor === null || !anchor.hasAttribute("href") || anchor.hasAttribute("download")) {
    return null;
  }
  if (anchor.target !== "" && anchor.target !== "_self") return null;
  const url = new URL(anchor.href, current.href);
  if (url.origin !== current.origin || url.pathname.startsWith("/api/")) return null;
  if (url.pathname === current.pathname && url.search === current.search) return null;
  const path = `${url.pathname}${url.search}${url.hash}` as Route;
  return path;
}

/** Đặt trong màn hình có biểu mẫu; `when` là `true` khi còn nội dung chưa lưu. */
export function UnsavedChangesGuard({ when }: { readonly when: boolean }) {
  const router = useRouter();
  const hasUnsavedRef = useRef(when);
  const [leave, setLeave] = useState<(() => void) | null>(null);

  useEffect(() => {
    hasUnsavedRef.current = when;
  }, [when]);

  const hasUnsaved = useCallback(() => hasUnsavedRef.current, []);
  useBeforeUnloadGuard(hasUnsaved);

  useEffect(() => {
    if (!when) return;

    function handleClick(event: MouseEvent) {
      if (!hasUnsavedRef.current) return;
      const path = leavingPath(event, window.location);
      if (path === null) return;
      event.preventDefault();
      event.stopPropagation();
      setLeave(() => () => router.push(path));
    }

    const navigation = (window as { readonly navigation?: NavigationTarget }).navigation;
    function handleNavigate(event: Event) {
      const { navigationType, destination, cancelable } = event as TraverseEvent;
      if (navigationType !== "traverse" || !cancelable || !destination.sameDocument) return;
      if (!hasUnsavedRef.current) return;
      event.preventDefault();
      setLeave(() => () => void navigation?.traverseTo(destination.key));
    }

    // Bắt ở `window` để chạy trước bộ xử lý của Next.js Link.
    window.addEventListener("click", handleClick, true);
    navigation?.addEventListener("navigate", handleNavigate);
    return () => {
      window.removeEventListener("click", handleClick, true);
      navigation?.removeEventListener("navigate", handleNavigate);
    };
  }, [router, when]);

  return (
    <DiscardChangesDialog
      open={leave !== null}
      onStay={() => setLeave(null)}
      onDiscard={() => {
        hasUnsavedRef.current = false;
        setLeave(null);
        leave?.();
      }}
    />
  );
}
