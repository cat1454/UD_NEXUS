"use client";
// Phần nhìn của khung trò chuyện nổi: khung mở (328 × 448 px, bo 12 px hai góc trên, bóng lg) và bong
// bóng bí danh khi thu nhỏ. Dữ liệu và thao tác do dock-conversation.tsx truyền vào.
import Link from "next/link";
import { forwardRef, type KeyboardEvent, type ReactNode, type Ref } from "react";

import { ActionMenu, type ActionMenuItem } from "@/components/drop/chat/action-menu";
import { TimeLeftBar } from "@/components/drop/chat/channel-parts";
import {
  aliasAvatarTone,
  initialsOf,
  type TimeLeftSnapshot,
} from "@/components/drop/chat/chat-model";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

type GlyphName = "minimize" | "expand" | "close";

const GLYPHS: Record<GlyphName, ReactNode> = {
  minimize: <path d="M5 10h10" />,
  expand: <path d="M11 4h5v5M16 4l-7 7M8 5H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-3" />,
  close: <path d="M5 5l10 10M15 5 5 15" />,
};

function Glyph({ name }: { readonly name: GlyphName }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4 shrink-0"
    >
      {GLYPHS[name]}
    </svg>
  );
}

const HEADER_BUTTON =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors duration-(--duration-fast) hover:bg-surface-sunken hover:text-text";

export function DockAvatar({
  name,
  size = "sm",
}: {
  readonly name: string;
  readonly size?: "sm" | "lg";
}) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold",
        name ? aliasAvatarTone(name) : "bg-primary-subtle text-primary",
        size === "lg" ? "size-12 text-base" : "size-8 text-sm",
      )}
    >
      {name ? initialsOf(name) : "…"}
    </span>
  );
}

export interface DockWindowFrameProps {
  /** Bí danh (hoặc họ tên khi hai bên đã cùng xem danh tính). */
  readonly title: string;
  /** "Bảng tin" hoặc "Phiên ghép đội". */
  readonly source: string;
  /** Chữ đồng hồ đã có "Còn …" hoặc trạng thái thay thế ("Đã hết hạn, chỉ đọc"). */
  readonly timeText?: string;
  readonly timeTone?: "normal" | "warning" | "muted";
  readonly timeLeft?: TimeLeftSnapshot | null;
  readonly fullHref: string;
  readonly menuItems?: readonly ActionMenuItem[];
  readonly onMinimize: () => void;
  readonly onClose: () => void;
  /** Vừa mở bằng tay: trượt nhẹ lên (chỉ khi người dùng không tắt chuyển động). */
  readonly animate?: boolean;
  /** Khung vừa tự bật lên vì có tin mới: vạch xanh 3 px trên đầu khung. */
  readonly fresh?: boolean;
  readonly children: ReactNode;
}

export const DockWindowFrame = forwardRef(function DockWindowFrame(
  {
    title,
    source,
    timeText,
    timeTone = "normal",
    timeLeft,
    fullHref,
    menuItems = [],
    onMinimize,
    onClose,
    animate = false,
    fresh = false,
    children,
  }: DockWindowFrameProps,
  ref: Ref<HTMLElement>,
) {
  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    // Esc trong hộp thoại hoặc menu ⋯ chỉ đóng chính nó.
    if (event.target instanceof Element && event.target.closest("dialog")) return;
    event.preventDefault();
    onMinimize();
  }

  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-label={`Trò chuyện với ${title}`}
      onKeyDown={handleKeyDown}
      data-dock-window=""
      className={cx(
        "pointer-events-auto flex h-112 max-h-[calc(100dvh-6rem)] w-82 flex-col overflow-hidden rounded-t-md border border-b-0 border-border bg-surface shadow-md",
        animate && "ui-enter",
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          "h-[3px] shrink-0 transition-colors duration-(--duration-base)",
          fresh ? "bg-primary" : "bg-transparent",
        )}
      />
      <header className="flex shrink-0 flex-col gap-1 border-b border-border px-2 pt-2 pb-1">
        <div className="flex items-center gap-2">
          <DockAvatar name={title} />
          <h2 className="min-w-0 flex-1 truncate text-base text-text" title={title}>
            {title}
          </h2>
          <ActionMenu
            label={`Thao tác với kênh của ${title}`}
            items={menuItems}
            variant="compact"
          />
          <button
            type="button"
            onClick={onMinimize}
            aria-label={`Thu nhỏ trò chuyện với ${title}`}
            title="Thu nhỏ (Esc)"
            className={HEADER_BUTTON}
          >
            <Glyph name="minimize" />
          </button>
          <Link
            href={{ pathname: fullHref }}
            aria-label={`Mở trang đầy đủ trò chuyện với ${title}`}
            title="Mở trang đầy đủ"
            className={HEADER_BUTTON}
          >
            <Glyph name="expand" />
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Đóng khung trò chuyện với ${title}`}
            title="Đóng khung"
            className={HEADER_BUTTON}
          >
            <Glyph name="close" />
          </button>
        </div>
        <p className="flex min-w-0 items-center gap-1 truncate pl-10 text-sm">
          <span className="text-muted">{source}</span>
          {timeText && (
            <>
              <span aria-hidden="true" className="text-muted">
                ·
              </span>
              <span
                className={cx(
                  "inline-flex min-w-0 items-center gap-1 truncate font-medium",
                  timeTone === "warning"
                    ? "text-warning"
                    : timeTone === "muted"
                      ? "text-muted"
                      : "text-text",
                )}
              >
                {timeTone !== "muted" && <Icon name="clock" />}
                {timeText}
              </span>
            </>
          )}
        </p>
        <TimeLeftBar snapshot={timeLeft ?? null} className="mt-1" />
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
});

export interface DockBubbleProps {
  readonly alias: string;
  readonly unread: number;
  readonly onOpen: () => void;
  readonly onClose: () => void;
  /** Vừa có tin mới: huy hiệu nảy nhẹ một lần. */
  readonly bump?: boolean;
  /** Vừa thu nhỏ: hiện dần. */
  readonly animate?: boolean;
  readonly buttonRef?: Ref<HTMLButtonElement>;
}

export function unreadLabel(count: number): string {
  return count > 99 ? "99+" : String(count);
}

export function DockBubble({
  alias,
  unread,
  onOpen,
  onClose,
  bump = false,
  animate = false,
  buttonRef,
}: DockBubbleProps) {
  return (
    <div className={cx("group pointer-events-auto relative", animate && "ui-enter")}>
      <button
        ref={buttonRef}
        type="button"
        onClick={onOpen}
        title={alias || undefined}
        aria-label={
          alias
            ? `Mở trò chuyện với ${alias}${unread > 0 ? `, ${unread} tin chưa đọc` : ""}`
            : "Mở trò chuyện đang tải"
        }
        className="relative inline-flex size-12 items-center justify-center rounded-full border border-border bg-surface shadow-md transition-transform duration-(--duration-fast) motion-safe:hover:-translate-y-0.5"
      >
        <DockAvatar name={alias} size="lg" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className={cx(
              "absolute -top-1 -right-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-xs font-semibold text-white ring-2 ring-surface",
              bump && "ui-pop",
            )}
          >
            {unreadLabel(unread)}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={onClose}
        aria-label={alias ? `Đóng trò chuyện với ${alias}` : "Đóng trò chuyện đang tải"}
        className="absolute -top-1 -left-1 inline-flex size-6 items-center justify-center rounded-full border border-border bg-surface text-muted opacity-0 shadow-sm transition-opacity duration-(--duration-fast) group-hover:opacity-100 focus-visible:opacity-100 hover:text-text"
      >
        <Glyph name="close" />
      </button>
    </div>
  );
}
