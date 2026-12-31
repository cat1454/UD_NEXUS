"use client";
// Nút Tin nhắn trên thanh trên (sinh viên, từ md): bấm mở danh sách các cuộc trò chuyện còn nhắn được,
// dùng đúng API của nút Tin nhắn trong khung chat nổi. Bấm một cuộc: trên máy tính có khung nổi thì mở ở
// góc dưới, còn lại mở trang đầy đủ. Số chưa đọc và tin cuối (T-367) dùng chung kho với khung nổi, cập
// nhật theo WS-22 kể cả khi danh sách đang đóng.
import Link, { type LinkProps } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { lastMessageLine, sumUnread } from "@/components/chat-dock/channel-unread";
import { UnreadBadge } from "@/components/chat-dock/dock-launcher";
import type { LauncherItem } from "@/components/chat-dock/launcher-data";
import { refreshChannelUnread, useChannelUnread } from "@/components/chat-dock/use-channel-unread";
import { conversationHref } from "@/components/chat-dock/dock-model";
import { isDockActive, openInDock } from "@/components/chat-dock/dock-store";
import { aliasAvatarTone, timeLeftLabel } from "@/components/drop/chat/chat-model";
import { ErrorAlert, Icon, LoadingSkeleton } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import { SymbolIcon } from "./symbol-icon";

function initials(alias: string) {
  const words = alias.trim().split(/\s+/u).filter(Boolean);
  const first = Array.from(words[0] ?? "?")[0] ?? "?";
  const last = words.length > 1 ? (Array.from(words[words.length - 1]!)[0] ?? "") : "";
  return (first + last).toLocaleUpperCase("vi-VN");
}

export function MessagesMenu({
  current,
  href,
}: {
  readonly current: boolean;
  readonly href: (url: string) => LinkProps<string>["href"];
}) {
  const pathname = usePathname();
  const panelId = useId();
  const headingId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [openedPath, setOpenedPath] = useState<string | null>(null);
  const open = openedPath === pathname;
  const setOpen = (next: boolean | ((value: boolean) => boolean)) => {
    setOpenedPath((prev) => {
      const resolved = typeof next === "function" ? next(prev === pathname) : next;
      return resolved ? pathname : null;
    });
  };
  const { data, error } = useChannelUnread();

  useEffect(() => {
    if (!open) return undefined;
    refreshChannelUnread();
    const outside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpenedPath(null);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function toggle() {
    setOpen((v) => !v);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    }
  }

  // Có khung nổi (máy tính, có chuột) thì mở ở góc dưới; không thì đi theo liên kết tới trang đầy đủ.
  function choose(event: { preventDefault: () => void }, item: LauncherItem) {
    setOpen(false);
    if (!isDockActive()) return;
    event.preventDefault();
    openInDock({ kind: item.kind, id: item.id, alias: item.alias });
  }

  const items = data ? [...data.feed, ...data.saved] : [];
  const unread = sumUnread(items);

  return (
    <>
      <Link
        href={href("/connections")}
        prefetch={false}
        aria-label={unread > 0 ? `Tin nhắn, ${unread} tin chưa đọc` : "Tin nhắn"}
        aria-current={current ? "page" : undefined}
        className={cx(
          "relative inline-flex min-h-touch min-w-touch items-center justify-center rounded-full hover:bg-primary-subtle hover:text-primary md:hidden",
          current ? "bg-primary-subtle text-primary" : "bg-surface-sunken",
        )}
      >
        <SymbolIcon name="chat" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5">
            <UnreadBadge count={unread} />
          </span>
        )}
      </Link>
      <div
        ref={rootRef}
        className="relative hidden shrink-0 md:block"
        onKeyDown={handleKeyDown}
        // Tab ra khỏi nút và danh sách thì đóng, để danh sách không còn che nội dung focus đi tới.
        onBlur={(event) => {
          const next = event.relatedTarget;
          if (open && next !== null && !event.currentTarget.contains(next)) {
            setOpen(false);
          }
        }}
      >
        <button
          ref={buttonRef}
          type="button"
          aria-label={unread > 0 ? `Tin nhắn, ${unread} tin chưa đọc` : "Tin nhắn"}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={toggle}
          className={cx(
            "relative inline-flex min-h-touch min-w-touch items-center justify-center rounded-full hover:bg-primary-subtle hover:text-primary",
            open || current ? "bg-primary-subtle text-primary" : "bg-surface-sunken",
          )}
        >
          <SymbolIcon name="chat" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5">
              <UnreadBadge count={unread} />
            </span>
          )}
        </button>
        {open && (
          <div
            id={panelId}
            role="region"
            aria-labelledby={headingId}
            className="ui-enter absolute right-0 z-(--z-dropdown) mt-2 flex max-h-[min(32rem,calc(100dvh-6rem))] w-90 flex-col overflow-hidden rounded-md border border-border bg-surface shadow-md"
          >
            <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3">
              <h2
                id={headingId}
                className="text-xs font-semibold tracking-wider text-muted uppercase"
              >
                Tin nhắn
              </h2>
              {unread > 0 && <span className="text-sm text-muted">{unread} tin chưa đọc</span>}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {error && !data ? (
                <div className="p-3">
                  <ErrorAlert
                    message={error}
                    blocking={false}
                    onRetry={refreshChannelUnread}
                    retryLabel="Tải lại"
                  />
                </div>
              ) : !data ? (
                <div className="p-4">
                  <LoadingSkeleton
                    variant="lines"
                    count={3}
                    label="Đang tải danh sách trò chuyện"
                  />
                </div>
              ) : items.length === 0 ? (
                <p className="px-5 py-4 text-sm text-muted">Chưa có cuộc trò chuyện nào đang mở.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {items.map((item) => (
                    <li key={`${item.kind}:${item.id}`}>
                      <Link
                        href={{ pathname: conversationHref(item) }}
                        prefetch={false}
                        onClick={(event) => choose(event, item)}
                        className="flex min-h-16 w-full items-center gap-3 px-5 py-2 text-left hover:bg-surface-sunken"
                      >
                        <span
                          aria-hidden="true"
                          className={cx(
                            "inline-flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                            aliasAvatarTone(item.alias),
                          )}
                        >
                          {initials(item.alias)}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="flex items-baseline gap-2">
                            <span className="truncate text-sm font-semibold text-text">
                              {item.alias}
                            </span>
                            <span className="shrink-0 text-sm text-muted">{item.source}</span>
                          </span>
                          {lastMessageLine(item.lastMessage) && (
                            <span
                              className={cx(
                                "truncate text-sm",
                                item.unreadCount > 0 ? "font-medium text-text" : "text-muted",
                              )}
                            >
                              {lastMessageLine(item.lastMessage)}
                            </span>
                          )}
                          <span
                            className={cx(
                              "inline-flex items-center gap-1 text-sm",
                              item.snapshot?.tone === "warning" ? "text-warning" : "text-muted",
                            )}
                          >
                            {item.snapshot && <Icon name="clock" />}
                            {item.snapshot ? timeLeftLabel(item.snapshot) : "Đã hết hạn"}
                          </span>
                        </span>
                        {item.unreadCount > 0 && (
                          <>
                            <UnreadBadge count={item.unreadCount} />
                            <span className="sr-only">{item.unreadCount} tin chưa đọc</span>
                          </>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Link
              href="/connections"
              onClick={() => setOpen(false)}
              className="flex min-h-12 items-center justify-center border-t border-border bg-surface-sunken text-sm font-semibold text-primary hover:text-primary-hover hover:underline"
            >
              Xem tất cả
            </Link>
          </div>
        )}
      </div>
    </>
  );
}
