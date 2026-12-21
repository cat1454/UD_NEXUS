"use client";
// Nút "Tin nhắn" ở góc dưới bên phải: mở danh sách ngắn các kênh còn nhắn được (kênh 72 giờ từ Bảng tin
// và kênh 7 ngày sau phiên ghép đội), bấm một mục để mở trong khung nổi. Danh sách chỉ đọc khi mở ra,
// dùng đúng API của trang Kết nối và Kết nối 7 ngày.
import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import {
  describeConnectionTime,
  type FeedConnectionSummary,
} from "@/components/connections/connection-model";
import {
  describeTimeLeft,
  timeLeftLabel,
  type TimeLeftSnapshot,
} from "@/components/drop/chat/chat-model";
import {
  SAVED_CONNECTIONS_URL,
  SAVED_SOURCE_LABEL,
  SAVED_TOTAL_MS,
  SAVED_WARNING_MS,
  type SavedChannelItem,
} from "@/components/drop/use-saved-channel";
import { ErrorAlert, Icon, LoadingSkeleton } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import { dockKey, type DockConversationRef } from "./dock-model";
import { openInDock, takePendingFocus } from "./dock-store";
import { DockAvatar, unreadLabel } from "./dock-window";

interface ConnectionPage {
  readonly data: FeedConnectionSummary[];
}

export interface LauncherItem extends DockConversationRef {
  readonly source: string;
  readonly snapshot: TimeLeftSnapshot | null;
}

export interface LauncherData {
  readonly feed: readonly LauncherItem[];
  readonly saved: readonly LauncherItem[];
}

/** Gom kết quả API thành mục của danh sách: chỉ kênh còn nhắn được, hạn gần nhất lên trước. */
export function toLauncherItems(
  feed: readonly FeedConnectionSummary[],
  saved: readonly SavedChannelItem[],
  nowMs: number,
): LauncherData {
  const byExpiry = (a: LauncherItem, b: LauncherItem) =>
    (a.snapshot?.percent ?? 101) - (b.snapshot?.percent ?? 101);
  return {
    feed: feed
      .filter(
        (item) =>
          (item.status === "OPEN" || item.status === "REVEALED") &&
          !!item.expiresAt &&
          Date.parse(item.expiresAt) > nowMs,
      )
      .map((item) => ({
        kind: "feed" as const,
        id: item.connectionId,
        alias: item.peerAlias,
        source: "Bảng tin",
        snapshot: describeConnectionTime(item, nowMs).snapshot,
      }))
      .sort(byExpiry),
    saved: saved
      .filter((item) => item.status === "OPEN")
      .map((item) => ({
        kind: "saved" as const,
        id: item.savedConnectionId,
        alias: item.peerAlias,
        source: SAVED_SOURCE_LABEL,
        snapshot: describeTimeLeft(item.expiresAt, SAVED_TOTAL_MS, nowMs, SAVED_WARNING_MS),
      }))
      .sort(byExpiry),
  };
}

export async function loadLauncherData(): Promise<{ data?: LauncherData; error?: string }> {
  const [open, revealed, saved] = await Promise.all([
    api<ConnectionPage>("/api/v1/connections?box=OPEN&page=1&size=20"),
    api<ConnectionPage>("/api/v1/connections?box=REVEALED&page=1&size=20"),
    api<SavedChannelItem[]>(SAVED_CONNECTIONS_URL),
  ]);
  const failed = [open, revealed, saved].find((r) => !r.ok);
  if (failed && !failed.ok) return { error: failed.problem.message };
  if (!open.ok || !revealed.ok || !saved.ok) return { error: "Không tải được danh sách." };
  return {
    data: toLauncherItems([...open.data.data, ...revealed.data.data], saved.data, Date.now()),
  };
}

export interface DockLauncherProps {
  readonly totalUnread: number;
  /** Khóa các cuộc đang có trong khung nổi để đánh dấu "Đang mở". */
  readonly openKeys: ReadonlySet<string>;
}

export function DockLauncher({ totalUnread, openKeys }: DockLauncherProps) {
  const panelId = useId();
  const headingId = useId();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<LauncherData>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Sau khi đóng một khung bằng nút ✕, focus quay về nút Tin nhắn để không rơi về đầu trang.
  useEffect(() => {
    if (takePendingFocus("launcher")) buttonRef.current?.focus({ preventScroll: true });
  });

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    void loadLauncherData().then((result) => {
      if (!alive) return;
      if (result.error) setError(result.error);
      else {
        setError("");
        setData(result.data);
      }
    });
    function handlePointer(event: PointerEvent) {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      setOpen(false);
    }
    document.addEventListener("pointerdown", handlePointer);
    return () => {
      alive = false;
      document.removeEventListener("pointerdown", handlePointer);
    };
  }, [open, version]);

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
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {error ? (
              <ErrorAlert
                message={error}
                blocking={false}
                onRetry={() => {
                  setError("");
                  setVersion((v) => v + 1);
                }}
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
        aria-label={totalUnread > 0 ? `Tin nhắn, ${totalUnread} tin chưa đọc` : undefined}
        onClick={() => setOpen((value) => !value)}
        className="relative inline-flex h-12 items-center gap-2 rounded-full border border-border bg-surface px-5 text-sm font-semibold text-text shadow-lg transition-colors duration-(--duration-fast) hover:border-primary hover:text-primary aria-expanded:border-primary aria-expanded:text-primary"
      >
        <Icon name="chat" className="size-5 text-primary" />
        Tin nhắn
        {totalUnread > 0 && (
          <span
            aria-hidden="true"
            className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-xs font-semibold text-white"
          >
            {unreadLabel(totalUnread)}
          </span>
        )}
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
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onChoose(item)}
                className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-(--duration-fast) hover:bg-surface-sunken"
              >
                <DockAvatar name={item.alias} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-base font-medium text-text">{item.alias}</span>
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
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
