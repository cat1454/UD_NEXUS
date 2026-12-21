"use client";
// Nút Tin nhắn trên thanh trên (sinh viên, từ md): bấm mở danh sách các cuộc trò chuyện còn nhắn được,
// dùng đúng API của nút Tin nhắn trong khung chat nổi. Bấm một cuộc: trên máy tính có khung nổi thì mở ở
// góc dưới, còn lại mở trang đầy đủ. Số chưa đọc và tin cuối chưa có trong API danh sách kết nối, nên
// phần đó hiện đủ chỗ và báo "Sắp mở" khi bấm.
import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import {
  loadLauncherData,
  type LauncherData,
  type LauncherItem,
} from "@/components/chat-dock/dock-launcher";
import { conversationHref } from "@/components/chat-dock/dock-model";
import { isDockActive, openInDock } from "@/components/chat-dock/dock-store";
import { timeLeftLabel } from "@/components/drop/chat/chat-model";
import { ErrorAlert, Icon, LoadingSkeleton } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import { SymbolIcon } from "./symbol-icon";

function initials(alias: string) {
  const words = alias.trim().split(/\s+/u).filter(Boolean);
  const first = Array.from(words[0] ?? "?")[0] ?? "?";
  const last = words.length > 1 ? (Array.from(words[words.length - 1]!)[0] ?? "") : "";
  return (first + last).toLocaleUpperCase("vi-VN");
}

export function MessagesMenu({ current }: { readonly current: boolean }) {
  const panelId = useId();
  const headingId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<{ data?: LauncherData; error?: string } | null>(null);
  const [version, setVersion] = useState(0);
  const [soon, setSoon] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    void loadLauncherData().then((next) => {
      if (alive) setResult(next);
    });
    const outside = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => {
      alive = false;
      document.removeEventListener("mousedown", outside);
    };
  }, [open, version]);

  function toggle() {
    setSoon(false);
    if (open) setResult(null);
    setOpen((v) => !v);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
      setResult(null);
      buttonRef.current?.focus();
    }
  }

  // Có khung nổi (máy tính, có chuột) thì mở ở góc dưới; không thì đi theo liên kết tới trang đầy đủ.
  function choose(event: { preventDefault: () => void }, item: LauncherItem) {
    setOpen(false);
    setResult(null);
    if (!isDockActive()) return;
    event.preventDefault();
    openInDock({ kind: item.kind, id: item.id, alias: item.alias });
  }

  const items = result?.data ? [...result.data.feed, ...result.data.saved] : [];

  return (
    <div
      ref={rootRef}
      className="relative hidden md:block"
      onKeyDown={handleKeyDown}
      // Tab ra khỏi nút và danh sách thì đóng, để danh sách không còn che nội dung focus đi tới.
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (open && next !== null && !event.currentTarget.contains(next)) {
          setOpen(false);
          setResult(null);
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label="Tin nhắn"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={toggle}
        className={cx(
          "relative inline-flex min-h-touch min-w-touch items-center justify-center rounded-full hover:bg-primary-subtle hover:text-primary",
          open || current ? "bg-primary-subtle text-primary" : "bg-surface-sunken",
        )}
      >
        <SymbolIcon name="chat" />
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
            <button
              type="button"
              onClick={() => setSoon(true)}
              className="inline-flex min-h-8 items-center gap-2 rounded-sm px-1 text-sm text-muted hover:text-text"
            >
              Chưa đọc
              <span className="rounded-sm bg-surface-sunken px-1.5 text-xs font-medium">
                Sắp mở
              </span>
            </button>
          </div>
          {soon && (
            <p role="status" className="border-b border-border px-5 py-2 text-sm text-muted">
              Số tin chưa đọc và tin nhắn cuối sắp mở.
            </p>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {result?.error ? (
              <div className="p-3">
                <ErrorAlert
                  message={result.error}
                  blocking={false}
                  onRetry={() => {
                    setResult(null);
                    setVersion((v) => v + 1);
                  }}
                  retryLabel="Tải lại"
                />
              </div>
            ) : !result ? (
              <div className="p-4">
                <LoadingSkeleton variant="lines" count={3} label="Đang tải danh sách trò chuyện" />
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
                        className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-sm font-semibold text-primary"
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
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link
            href="/connections"
            onClick={() => setOpen(false)}
            className="flex min-h-12 items-center justify-center border-t border-border text-sm font-semibold text-primary hover:bg-surface-sunken"
          >
            Xem tất cả
          </Link>
        </div>
      )}
    </div>
  );
}
