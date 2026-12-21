"use client";
// Nút "⋯" mở danh sách thao tác (mẫu disclosure): nút thật có aria-expanded, các mục là nút thường nên
// bàn phím và trình đọc màn hình dùng được ngay. Mũi tên lên/xuống chuyển mục, Esc đóng và trả focus về
// nút mở, bấm ra ngoài thì đóng. Bảng thao tác gắn vào body (portal) và đặt `position: fixed` theo vị trí
// nút: không bị khung cuộn của luồng tin cắt mất và không bị vùng aria-live của luồng tin đọc lại.
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { cx } from "@/components/ui/cx";

export interface ActionMenuItem {
  readonly key: string;
  readonly label: string;
  readonly onSelect: () => void;
  readonly tone?: "danger";
  readonly disabled?: boolean;
}

export interface ActionMenuProps {
  /** Tên đọc cho trình đọc màn hình của nút "⋯" (ví dụ "Thao tác với tin nhắn của Gió"). */
  readonly label: string;
  readonly items: readonly ActionMenuItem[];
  /**
   * `subtle`: nút mờ cạnh tin nhắn; `default`: nút viền ở đầu kênh; `compact`: nút 32 px ở đầu khung
   * trò chuyện nổi (chỉ có trên máy tính dùng chuột, vẫn 44 px khi màn hình cảm ứng).
   */
  readonly variant?: "subtle" | "default" | "compact";
  readonly className?: string;
}

interface Position {
  readonly top: number;
  readonly left: number;
  readonly placeAbove: boolean;
}

const PANEL_WIDTH = 224;

function DotsIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5 shrink-0" fill="currentColor">
      <circle cx="4.5" cy="10" r="1.6" />
      <circle cx="10" cy="10" r="1.6" />
      <circle cx="15.5" cy="10" r="1.6" />
    </svg>
  );
}

export function ActionMenu({ label, items, variant = "subtle", className }: ActionMenuProps) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<Position | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const estimatedHeight = Math.min(items.length * 48 + 12, 320);
    const placeAbove =
      rect.bottom + estimatedHeight + 8 > viewportHeight && rect.top > estimatedHeight + 8;
    const left = Math.min(
      Math.max(8, rect.right - PANEL_WIDTH),
      Math.max(8, viewportWidth - PANEL_WIDTH - 8),
    );
    setPosition({
      top: placeAbove ? rect.top - 4 : rect.bottom + 4,
      left,
      placeAbove,
    });
  }, [items.length]);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    function handlePointer(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    }
    function handleReposition() {
      place();
    }
    document.addEventListener("pointerdown", handlePointer);
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const first = panelRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    first?.focus({ preventScroll: true });
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    place();
    setOpen(true);
  }

  function handlePanelKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(
      panelRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [],
    );
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      buttons[(index + 1) % buttons.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      buttons[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      buttons[buttons.length - 1]?.focus();
    } else if (event.key === "Tab") {
      // Bảng nằm cuối body: trả focus về nút mở để Tab tiếp theo đi đúng thứ tự trang.
      event.preventDefault();
      close(true);
    }
  }

  if (items.length === 0) return null;

  return (
    <div className={cx("relative inline-flex", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            place();
            setOpen(true);
          } else if (event.key === "Escape" && open) {
            event.preventDefault();
            close(true);
          }
        }}
        className={cx(
          "inline-flex items-center justify-center rounded-md transition-colors duration-(--duration-fast)",
          variant === "compact" ? "size-8 pointer-coarse:size-11" : "min-h-touch min-w-touch",
          variant === "default"
            ? "border border-border-control bg-surface text-text shadow-sm hover:border-primary hover:bg-primary-subtle aria-expanded:border-primary"
            : "text-muted hover:bg-surface-sunken hover:text-text aria-expanded:bg-surface-sunken aria-expanded:text-text",
        )}
      >
        <DotsIcon />
      </button>
      {open &&
        position &&
        createPortal(
          <div
            ref={panelRef}
            id={panelId}
            onKeyDown={handlePanelKeyDown}
            style={{
              top: position.top,
              left: position.left,
              width: PANEL_WIDTH,
              transform: position.placeAbove ? "translateY(-100%)" : undefined,
            }}
            className="ui-enter fixed z-(--z-dropdown) flex flex-col gap-1 rounded-lg border border-border bg-surface p-2 text-left shadow-lg"
          >
            {items.map((item) => (
              <button
                key={item.key}
                type="button"
                disabled={item.disabled}
                onClick={() => {
                  close(true);
                  item.onSelect();
                }}
                className={cx(
                  "flex min-h-10 w-full items-center rounded-md px-3 text-left text-sm font-medium pointer-coarse:min-h-touch",
                  "disabled:cursor-not-allowed disabled:text-muted disabled:opacity-60",
                  item.tone === "danger"
                    ? "text-danger enabled:hover:bg-danger-subtle"
                    : "text-text enabled:hover:bg-surface-sunken",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
