"use client";
// Luồng tin dùng chung (role="log", aria-live="polite"): dải ngày, mỗi tin chỉ ghi HH:mm, tin của mình
// nằm bên phải, tin nối tiếp cùng người gửi không lặp tên. Tự cuộn tới tin mới khi người dùng đang ở gần
// cuối và không thao tác bên trong luồng; tải tin cũ hơn thì giữ nguyên chỗ đang đọc.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui";
import { cx } from "@/components/ui/cx";

import {
  aliasAvatarTone,
  formatChatClock,
  groupMessagesByDay,
  initialsOf,
  isContinuation,
  isNearBottom,
  type ChatMessageView,
} from "./chat-model";

export interface ChatLogProps {
  readonly messages: readonly ChatMessageView[];
  /** Tên vùng log cho trình đọc màn hình. */
  readonly label: string;
  readonly emptyState?: ReactNode;
  /** Thao tác riêng của từng tin (thường là nút "⋯"). */
  readonly renderActions?: (message: ChatMessageView) => ReactNode;
  readonly older?: {
    readonly hasOlder: boolean;
    readonly loading: boolean;
    readonly onLoad: () => void;
  };
  /** Lớp chiều cao/khung của vùng cuộn. */
  readonly className?: string;
  /** `flush`: sát mép, không bo góc (trong khung trò chuyện nổi hẹp 328 px). */
  readonly variant?: "card" | "flush";
}

export function ChatLog({
  messages,
  label,
  emptyState,
  renderActions,
  older,
  className,
  variant = "card",
}: ChatLogProps) {
  const logRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const edgesRef = useRef<{ first?: string; last?: string; height: number }>({ height: 0 });
  const [nowMs, setNowMs] = useState(0);

  // Mốc "hôm nay" chỉ đọc trên trình duyệt để HTML máy chủ và máy khách khớp nhau.
  useEffect(() => {
    const sync = () => setNowMs(Date.now());
    const first = window.setTimeout(sync, 0);
    const timer = window.setInterval(sync, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);

  const firstId = messages[0]?.id;
  const lastId = messages[messages.length - 1]?.id;

  useLayoutEffect(() => {
    const log = logRef.current;
    if (!log) return;
    const previous = edgesRef.current;
    const prepended =
      previous.first !== undefined && previous.first !== firstId && previous.last === lastId;
    if (prepended) {
      // Tin cũ chèn lên đầu: giữ nguyên đoạn đang đọc thay vì nhảy lên.
      log.scrollTop += log.scrollHeight - previous.height;
    } else if (followRef.current && !log.contains(document.activeElement)) {
      log.scrollTop = log.scrollHeight;
    }
    edgesRef.current = { first: firstId, last: lastId, height: log.scrollHeight };
  }, [firstId, lastId, messages.length]);

  const groups = groupMessagesByDay(messages, nowMs);

  return (
    <div
      ref={logRef}
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      aria-label={label}
      tabIndex={0}
      onScroll={(event) => {
        followRef.current = isNearBottom(event.currentTarget);
      }}
      className={cx(
        "flex flex-col gap-1 overflow-y-auto overscroll-contain bg-surface-sunken/50 py-3",
        variant === "flush" ? "px-3" : "rounded-lg px-3 sm:px-4",
        className,
      )}
    >
      {older?.hasOlder && (
        <div className="flex justify-center pb-2">
          <Button variant="secondary" size="sm" loading={older.loading} onClick={older.onLoad}>
            {older.loading ? "Đang tải…" : "Tải tin nhắn cũ hơn"}
          </Button>
        </div>
      )}

      {messages.length === 0 && emptyState !== undefined && (
        <div className="m-auto max-w-sm px-2 py-6 text-center text-sm text-muted">{emptyState}</div>
      )}

      {groups.map((group) => (
        <div key={group.key || "khong-ro-ngay"} className="flex flex-col gap-1">
          {group.label && (
            <p className="mx-auto my-2 rounded-full border border-border bg-surface px-3 py-1 text-sm font-medium text-muted shadow-sm">
              {group.label}
            </p>
          )}
          {group.messages.map((message, index) => (
            <ChatBubble
              key={message.id}
              message={message}
              continuation={isContinuation(group.messages[index - 1], message)}
              actions={renderActions?.(message)}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function ChatBubble({
  message,
  continuation,
  actions,
}: {
  readonly message: ChatMessageView;
  readonly continuation: boolean;
  readonly actions: ReactNode;
}) {
  const time = formatChatClock(message.createdAt);

  if (message.isSystem) {
    return (
      <article className="ui-msg-in mx-auto my-2 flex w-full max-w-xl items-start gap-2 rounded-lg border border-system/20 bg-system-subtle px-3 py-2 text-sm text-text">
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-system">
            {message.author} · <time dateTime={message.createdAt}>{time}</time>
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words">{message.text}</p>
        </div>
        {actions}
      </article>
    );
  }

  return (
    <article
      className={cx(
        "ui-msg-in group flex items-end gap-2",
        message.isMine ? "flex-row-reverse" : "flex-row",
        continuation ? "mt-1" : "mt-2",
      )}
    >
      {!message.isMine && (
        <span
          aria-hidden="true"
          className={cx(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
            aliasAvatarTone(message.author),
            continuation && "invisible",
          )}
        >
          {initialsOf(message.author)}
        </span>
      )}
      <div
        className={cx(
          "flex min-w-0 max-w-4/5 flex-col sm:max-w-3/4",
          message.isMine ? "items-end" : "items-start",
        )}
      >
        <p
          className={cx(
            "mb-1 flex flex-wrap items-center gap-x-2 px-1 text-sm text-muted",
            continuation && "sr-only",
          )}
        >
          <span className="font-semibold text-text">{message.isMine ? "Bạn" : message.author}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={message.createdAt}>{time}</time>
        </p>
        <div
          className={cx("flex items-start gap-1", message.isMine ? "flex-row-reverse" : "flex-row")}
        >
          <div
            className={cx(
              "min-w-0 rounded-lg px-3 py-2 text-base shadow-sm",
              message.isMine
                ? "rounded-br-sm bg-primary text-white"
                : "rounded-bl-sm border border-border bg-surface text-text",
              message.pinned && "ring-2 ring-warning-strong/60",
            )}
          >
            <p className="whitespace-pre-wrap break-words">{message.text}</p>
            {(message.pinned || continuation) && (
              <p
                className={cx(
                  "mt-1 flex items-center gap-2 text-sm",
                  message.isMine ? "justify-end text-white/85" : "text-muted",
                )}
              >
                {message.pinned && (
                  <span
                    className={cx(
                      "inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-medium",
                      message.isMine ? "bg-white/20 text-white" : "bg-warning-subtle text-warning",
                    )}
                  >
                    <PinGlyph />
                    Đã ghim
                  </span>
                )}
                {continuation && (
                  <time dateTime={message.createdAt} aria-hidden="true">
                    {time}
                  </time>
                )}
              </p>
            )}
          </div>
          {actions && (
            <div className="shrink-0 self-center opacity-100 md:opacity-60 md:group-hover:opacity-100 md:focus-within:opacity-100">
              {actions}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

/** Biểu tượng ghim nhỏ đi kèm nhãn "Đã ghim" (huy hiệu luôn có biểu tượng). */
function PinGlyph() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-3 shrink-0"
    >
      <path d="M7 3h6l-1 5 3 3H5l3-3zM10 11v6" />
    </svg>
  );
}
