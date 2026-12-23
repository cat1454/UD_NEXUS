"use client";
// Nút "Tin nhắn" ở góc dưới bên phải: mở danh sách ngắn các kênh còn nhắn được (kênh 72 giờ từ Bảng tin
// và kênh 7 ngày sau phiên ghép đội), bấm một mục để mở trong khung nổi. Số chưa đọc và tin cuối (T-367)
// lấy từ kho dùng chung với thanh trên (use-channel-unread), cập nhật theo WS-22.
import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { timeLeftLabel } from "@/components/drop/chat/chat-model";
import { ErrorAlert, Icon, LoadingSkeleton } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import { lastMessageLine, sumUnread } from "./channel-unread";
import { dockKey } from "./dock-model";
import { openInDock, takePendingFocus } from "./dock-store";
import {
  loadLauncherData,
  toLauncherItems,
  type LauncherData,
  type LauncherItem,
} from "./launcher-data";
import { refreshChannelUnread, useChannelUnread } from "./use-channel-unread";
import { DockAvatar, unreadLabel } from "./dock-window";

export { loadLauncherData, toLauncherItems, type LauncherData, type LauncherItem };

export interface DockLauncherProps {
  readonly totalUnread: number;
  /** Khóa các cuộc đang có trong khung nổi để đánh dấu "Đang mở". */
  readonly openKeys: ReadonlySet<string>;
}

export function DockLauncher({ totalUnread, openKeys }: DockLauncherProps) {
  const panelId = useId();
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const { data, error } = useChannelUnread();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Sau khi đóng một khung bằng nút ✕, focus quay về nút Tin nhắn để không rơi về đầu trang.
  useEffect(() => {
    if (takePendingFocus("launcher")) buttonRef.current?.focus({ preventScroll: true });
  });

  useEffect(() => {
    if (!open) return undefined;
    refreshChannelUnread();
    function handlePointer(event: PointerEvent) {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      setOpen(false);
    }
    document.addEventListener("pointerdown", handlePointer);
    return () => document.removeEventListener("pointerdown", handlePointer);
  }, [open]);
  // Số từ máy chủ đã gồm cả tin trong khung đang thu nhỏ; chưa tải được thì dùng số đếm tại chỗ.
  const unread = data ? sumUnread([...data.feed, ...data.saved]) : totalUnread;

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  }

  function choose(item: LauncherItem) {
    setOpen(false);
    openInDock({ kind: item.kind, id: item.id, alias: item.alias });
  }

  return (
    <div ref={rootRef} className="pointer-events-auto relative" onKeyDown={handleKeyDown}>
      {open && (
        <div
          id={panelId}
          role="region"
          aria-labelledby={headingId}
          className="ui-enter absolute right-0 bottom-full mb-3 flex max-h-112 w-80 flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-md"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 id={headingId} className="text-base text-text">
              Tin nhắn
            </h2>
            <Link
              href="/connections"
              onClick={() => setOpen(false)}
              className="text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              Xem tất cả
            </Link>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            {error && !data ? (
              <ErrorAlert
                message={error}
                blocking={false}
                onRetry={refreshChannelUnread}
                retryLabel="Tải lại"
              />
            ) : !data ? (
              <LoadingSkeleton variant="lines" count={3} label="Đang tải danh sách trò chuyện" />
            ) : data.feed.length === 0 && data.saved.length === 0 ? (
              <div className="flex flex-col items-start gap-2 p-2 text-sm text-muted">
                <p className="font-medium text-text">Chưa có cuộc trò chuyện nào đang mở</p>
                <p>Kết nối với người bạn gặp ở Bảng tin hoặc lưu kết nối sau phiên ghép đội.</p>
                <Link
                  href="/feed"
                  onClick={() => setOpen(false)}
                  className="font-medium text-primary underline underline-offset-4"
                >
                  Đến Bảng tin
                </Link>
              </div>
            ) : (
              <>
                <LauncherGroup
                  title="Bảng tin · 72 giờ"
                  items={data.feed}
                  openKeys={openKeys}
                  onChoose={choose}
                />
                <LauncherGroup
                  title="Phiên ghép đội · 7 ngày"
                  items={data.saved}
                  openKeys={openKeys}
                  onChoose={choose}
                />
              </>
            )}
          </div>
        </div>
      )}
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={unread > 0 ? `Tin nhắn, ${unread} tin chưa đọc` : undefined}
        onClick={() => setOpen((value) => !value)}
        className="relative inline-flex h-12 items-center gap-2 rounded-full border border-border bg-surface px-5 text-sm font-semibold text-text shadow-lg transition-colors duration-(--duration-fast) hover:border-primary hover:text-primary aria-expanded:border-primary aria-expanded:text-primary"
      >
        <Icon name="chat" className="size-5 text-primary" />
        {"Tin nhắn "}
        {unread > 0 && <UnreadBadge count={unread} />}
      </button>
    </div>
  );
}

function LauncherGroup({
  title,
  items,
  openKeys,
  onChoose,
}: {
  readonly title: string;
  readonly items: readonly LauncherItem[];
  readonly openKeys: ReadonlySet<string>;
  readonly onChoose: (item: LauncherItem) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="flex flex-col gap-1 pb-2">
      <h3 className="px-2 pt-1 pb-1 text-sm font-medium text-muted">{title}</h3>
      <ul className="ui-stagger flex flex-col">
        {items.map((item) => {
          const inDock = openKeys.has(dockKey(item.kind, item.id));
          const tone = item.snapshot?.tone;
          const preview = lastMessageLine(item.lastMessage);
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onChoose(item)}
                className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-(--duration-fast) hover:bg-surface-sunken"
              >
                <DockAvatar name={item.alias} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span
                    className={cx(
                      "truncate text-base text-text",
                      item.unreadCount > 0 ? "font-semibold" : "font-medium",
                    )}
                  >
                    {item.alias}
                  </span>
                  {preview && (
                    <span
                      className={cx(
                        "truncate text-sm",
                        item.unreadCount > 0 ? "font-medium text-text" : "text-muted",
                      )}
                    >
                      {preview}
                    </span>
                  )}
                  {item.snapshot && (
                    <span
                      className={cx(
                        "inline-flex items-center gap-1 text-sm",
                        tone === "warning" ? "text-warning" : "text-muted",
                      )}
                    >
                      <Icon name="clock" />
                      {timeLeftLabel(item.snapshot)}
                    </span>
                  )}
                </span>
                {inDock && <span className="shrink-0 text-sm text-muted">Đang mở</span>}
                {item.unreadCount > 0 && (
                  <>
                    <UnreadBadge count={item.unreadCount} />
                    <span className="sr-only">{item.unreadCount} tin chưa đọc</span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Huy hiệu số chưa đọc (tối đa "99+"); số đầy đủ đọc qua nhãn của nút hoặc dòng. */
export function UnreadBadge({ count }: { readonly count: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-danger px-1 text-xs font-semibold text-white"
    >
      {unreadLabel(count)}
    </span>
  );
}
