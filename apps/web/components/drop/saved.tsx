"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import { ActionMenu, type ActionMenuItem } from "./chat/action-menu";
import {
  AliasAvatar,
  BlockedNotice,
  ChannelHeader,
  SourceLine,
  TimeLeftBar,
} from "./chat/channel-parts";
import { ChatComposer } from "./chat/chat-composer";
import { ChatLog } from "./chat/chat-log";
import {
  CHAT_MESSAGE_MAX_LENGTH,
  codePointLength,
  describeTimeLeft,
  formatChatClock,
  formatShortDateTime,
  type ChatMessageView,
} from "./chat/chat-model";
import { ReportDialog } from "./chat/report-dialog";

const SAVED_TOTAL_MS = 7 * 86_400_000;
const SAVED_WARNING_MS = 24 * 3_600_000;
const SOURCE_LABEL = "Phiên ghép đội";

interface SavedChannelItem {
  readonly savedConnectionId: string;
  readonly peerAlias: string;
  readonly expiresAt: string;
  readonly status: "OPEN" | "EXPIRED" | "CLOSED";
}

interface SavedMessage {
  readonly messageId: string;
  readonly text: string;
  readonly alias: string;
  readonly createdAt: string;
  readonly isMine: boolean;
}

interface CursorResponse {
  readonly data: SavedMessage[];
  readonly nextCursor: string | null;
}

const url = "/api/v1/saved-connections";

function mergeMessages(existing: readonly SavedMessage[], incoming: readonly SavedMessage[]) {
  const byId = new Map<string, SavedMessage>();
  for (const m of existing) byId.set(m.messageId, m);
  for (const m of incoming) byId.set(m.messageId, m);
  return [...byId.values()].sort(
    (a, b) =>
      Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.messageId.localeCompare(b.messageId),
  );
}

function closedText(status: SavedChannelItem["status"]): string | undefined {
  if (status === "EXPIRED") return "đã hết 7 ngày, chỉ đọc";
  if (status === "CLOSED") return "đã đóng, chỉ đọc";
  return undefined;
}

/** Đồng hồ máy khách cập nhật mỗi 30 giây; 0 cho tới khi chạy trên trình duyệt. */
function useNowMs(intervalMs = 30_000): number {
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    const sync = () => setNowMs(Date.now());
    const init = window.setTimeout(sync, 0);
    const timer = window.setInterval(sync, intervalMs);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(timer);
    };
  }, [intervalMs]);
  return nowMs;
}

export function SavedChannel({ id }: { readonly id?: string }) {
  return id ? <SavedConnectionChannel id={id} /> : <SavedConnectionsList />;
}

function SavedConnectionsList() {
  const [channels, setChannels] = useState<SavedChannelItem[]>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const nowMs = useNowMs();

  useEffect(() => {
    let alive = true;
    async function load() {
      const result = await api<SavedChannelItem[]>(url);
      if (!alive) return;
      if (!result.ok) {
        setError(result.problem.message);
        return;
      }
      setError("");
      setChannels(result.data);
    }
    void load();
    return () => {
      alive = false;
    };
  }, [version]);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl text-text sm:text-3xl">Kết nối 7 ngày</h1>
        <p className="text-muted">
          Khi hai bạn cùng chọn Lưu kết nối ở cuối phiên ghép đội, kênh ẩn danh mở thêm 7 ngày để
          trao đổi rồi mới quyết định.
        </p>
        <Link
          href={{ pathname: "/connections" }}
          className="inline-flex min-h-touch w-fit items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Kết nối từ Bảng tin
          <Icon name="arrow-right" />
        </Link>
      </header>

      {error && (
        <ErrorAlert
          message={error}
          onRetry={() => {
            setError("");
            setVersion((v) => v + 1);
          }}
          retryLabel="Tải lại"
        />
      )}

      {!channels && !error && (
        <LoadingSkeleton variant="lines" count={4} label="Đang tải danh sách kênh 7 ngày" />
      )}

      {channels?.length === 0 && (
        <EmptyState
          icon="chat"
          headingLevel={2}
          title="Chưa có kênh 7 ngày nào"
          description="Kênh xuất hiện ở đây khi bạn và người cùng phòng đều chọn Lưu kết nối 7 ngày ở cuối phiên ghép đội."
          action={
            <Link href={{ pathname: "/drop" }} className={actionStyles("primary", "sm")}>
              Xem lịch phiên ghép đội
            </Link>
          }
        />
      )}

      {channels && channels.length > 0 && (
        <ul className="ui-stagger flex flex-col gap-3">
          {channels.map((c) => {
            const snapshot =
              c.status === "OPEN"
                ? describeTimeLeft(c.expiresAt, SAVED_TOTAL_MS, nowMs, SAVED_WARNING_MS)
                : null;
            return (
              <li
                key={c.savedConnectionId}
                className="relative flex items-center gap-3 rounded-lg border border-border bg-surface p-4 shadow-sm transition-shadow duration-(--duration-fast) hover:shadow-md"
              >
                <AliasAvatar name={c.peerAlias} />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={{ pathname: `/saved-connections/${c.savedConnectionId}` }}
                      className="font-semibold text-text no-underline after:absolute after:inset-0 after:rounded-lg hover:text-primary"
                    >
                      {c.peerAlias}
                    </Link>
                    {c.status !== "OPEN" && (
                      <StatusBadge
                        status={c.status}
                        label={c.status === "EXPIRED" ? "Hết hạn" : "Đã đóng"}
                      />
                    )}
                  </div>
                  <SourceLine
                    source={SOURCE_LABEL}
                    snapshot={snapshot}
                    fallback={closedText(c.status)}
                  />
                  <TimeLeftBar snapshot={snapshot} className="max-w-xs" />
                </div>
                <Icon name="arrow-right" className="text-muted" />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function SavedConnectionChannel({ id }: { readonly id: string }) {
  const [channels, setChannels] = useState<SavedChannelItem[]>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useState<SavedMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [reportTarget, setReportTarget] = useState<ChatMessageView | null>(null);
  const nowMs = useNowMs();

  const outgoingRef = useRef({ text: "", clientMsgId: "" });
  const selected = channels?.find((c) => c.savedConnectionId === id);
  const path = `${url}/${id}`;

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      const result = await api<SavedChannelItem[]>(
        `${url}?savedConnectionId=${encodeURIComponent(id)}`,
      );
      if (!alive) return;
      if (!result.ok) {
        setError(result.problem.message);
        return;
      }
      setError("");
      setChannels(result.data);
      const current = result.data.find((c) => c.savedConnectionId === id);
      if (current) {
        const r = await api<CursorResponse>(`${path}/messages`);
        if (!alive) return;
        if (r.ok) {
          // API-54 sắp theo UUIDv7 giảm dần. Trang đầu thay thế toàn bộ đoạn vừa đọc.
          const boundary = r.data.nextCursor;
          setMessages((prev) =>
            mergeMessages(boundary ? prev.filter((m) => m.messageId < boundary) : [], r.data.data),
          );
          setNextCursor((old) => (boundary === null || old === undefined ? boundary : old));
        } else {
          setError(r.problem.message);
        }
        if (current.status === "OPEN") {
          timer = setTimeout(() => void load(), 5000);
        }
      }
    }

    void load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [id, path, version]);

  const loadOlder = useCallback(async () => {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    const r = await api<CursorResponse>(
      `${path}/messages?before=${encodeURIComponent(nextCursor)}`,
    );
    setLoadingOlder(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setMessages((prev) => mergeMessages(prev, r.data.data));
    setNextCursor(r.data.nextCursor);
  }, [loadingOlder, nextCursor, path]);

  async function sendMessage() {
    const trimmed = text.trim();
    if (!trimmed || sending || codePointLength(trimmed) > CHAT_MESSAGE_MAX_LENGTH) return;
    if (outgoingRef.current.text !== trimmed) {
      outgoingRef.current = { text: trimmed, clientMsgId: crypto.randomUUID() };
    }
    setSending(true);
    setError("");
    const r = await api<{ messageId: string }>(`${path}/messages`, {
      method: "POST",
      body: outgoingRef.current,
    });
    setSending(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setText("");
    outgoingRef.current = { text: "", clientMsgId: "" };
    setVersion((v) => v + 1);
  }

  async function confirmClose() {
    if (actionBusy) return;
    setActionBusy(true);
    const r = await api(`${path}/close`, { method: "POST" });
    setActionBusy(false);
    setCloseConfirmOpen(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setNotice("Đã đóng kênh. Hai bạn vẫn xem lại được lịch sử trò chuyện.");
    setVersion((v) => v + 1);
  }

  async function confirmBlock() {
    if (!selected || actionBusy) return;
    setActionBusy(true);
    const r = await api("/api/v1/alias-blocks", {
      method: "POST",
      body: {
        contextType: "SAVED_CONNECTION",
        contextId: id,
        alias: selected.peerAlias,
      },
    });
    setActionBusy(false);
    setBlockConfirmOpen(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setBlocked(true);
  }

  async function submitReport(reason: string, note: string): Promise<string | null> {
    if (!reportTarget) return null;
    const r = await api("/api/v1/reports", {
      method: "POST",
      body: {
        targetType: "SAVED_CONNECTION_MESSAGE",
        targetId: reportTarget.id,
        reason,
        ...(note ? { note } : {}),
      },
    });
    if (!r.ok) return r.problem.message;
    setReportTarget(null);
    setNotice(`Đã gửi báo cáo tin của ${reportTarget.author}. Bộ phận kiểm duyệt sẽ xem xét.`);
    return null;
  }

  if (error && !channels) {
    return (
      <div className="mx-auto max-w-3xl">
        <h1 className="sr-only">Kết nối 7 ngày</h1>
        <ErrorAlert
          message={error}
          onRetry={() => {
            setError("");
            setVersion((v) => v + 1);
          }}
          retryLabel="Tải lại"
        />
      </div>
    );
  }

  if (!channels) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <h1 className="sr-only">Kết nối 7 ngày</h1>
        <LoadingSkeleton variant="lines" count={6} label="Đang tải kênh kết nối" />
      </div>
    );
  }

  if (!selected) {
    return (
      <NotFoundState
        headingLevel={1}
        title="Không tìm thấy kênh kết nối"
        description="Kênh không tồn tại hoặc bạn không phải một trong hai người của kênh này."
        backHref="/saved-connections"
        backLabel="Về Kết nối 7 ngày"
        className="mx-auto max-w-3xl"
      />
    );
  }

  const isOpen = selected.status === "OPEN" && !blocked;
  const snapshot =
    selected.status === "OPEN"
      ? describeTimeLeft(selected.expiresAt, SAVED_TOTAL_MS, nowMs, SAVED_WARNING_MS)
      : null;
  const chatMessages: ChatMessageView[] = messages.map((m) => ({
    id: m.messageId,
    text: m.text,
    author: m.isMine ? "Bạn" : m.alias,
    isMine: m.isMine,
    createdAt: m.createdAt,
  }));
  const latestPeerMessage = [...chatMessages].reverse().find((m) => !m.isMine);

  const menuItems: ActionMenuItem[] = [
    ...(latestPeerMessage
      ? [
          {
            key: "report",
            label: "Báo cáo tin gần nhất",
            onSelect: () => setReportTarget(latestPeerMessage),
          },
        ]
      : []),
    ...(isOpen
      ? [{ key: "close", label: "Đóng kênh", onSelect: () => setCloseConfirmOpen(true) }]
      : []),
    ...(!blocked
      ? [
          {
            key: "block",
            label: `Chặn ${selected.peerAlias}`,
            tone: "danger" as const,
            onSelect: () => setBlockConfirmOpen(true),
          },
        ]
      : []),
  ];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <ChannelHeader
        backHref="/saved-connections"
        backLabel="Về Kết nối 7 ngày"
        title={selected.peerAlias}
        meta={
          <p className="flex flex-wrap gap-x-1.5">
            <SourceLine
              source={SOURCE_LABEL}
              snapshot={snapshot}
              fallback={closedText(selected.status)}
            />
            {selected.status === "OPEN" && (
              <span className="text-sm text-muted max-sm:hidden">
                · hết hạn lúc {formatShortDateTime(selected.expiresAt)}
              </span>
            )}
          </p>
        }
        badge={
          selected.status !== "OPEN" ? (
            <StatusBadge
              status={selected.status}
              label={selected.status === "EXPIRED" ? "Hết hạn" : "Đã đóng"}
            />
          ) : undefined
        }
        timeLeft={snapshot}
        menuLabel={`Thao tác với kênh của ${selected.peerAlias}`}
        menuItems={menuItems}
      />

      {blocked && (
        <BlockedNotice
          alias={selected.peerAlias}
          backHref="/saved-connections"
          backLabel="Về danh sách kênh"
        />
      )}

      {notice && (
        <p
          role="status"
          className="ui-enter rounded-lg border border-border bg-surface px-4 py-2.5 text-sm text-text shadow-sm"
        >
          {notice}
        </p>
      )}

      <section
        aria-label="Trò chuyện"
        className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3 shadow-sm sm:p-4"
      >
        <ChatLog
          messages={chatMessages}
          label={`Tin nhắn với ${selected.peerAlias}`}
          className="h-[clamp(18rem,calc(100dvh-20rem),40rem)]"
          older={{
            hasOlder: Boolean(nextCursor),
            loading: loadingOlder,
            onLoad: () => void loadOlder(),
          }}
          emptyState={
            <>
              <span className="block font-medium text-text">Chưa có tin nhắn nào</span>
              {isOpen ? "Gửi lời chào để tiếp tục câu chuyện từ phiên ghép đội." : null}
            </>
          }
          renderActions={(message) =>
            message.isMine ? null : (
              <ActionMenu
                label={`Thao tác với tin nhắn của ${message.author} lúc ${formatChatClock(message.createdAt)}`}
                items={[
                  {
                    key: "report",
                    label: "Báo cáo tin này",
                    tone: "danger",
                    onSelect: () => setReportTarget(message),
                  },
                ]}
              />
            )
          }
        />

        {error && (
          <ErrorAlert
            message={error}
            blocking={false}
            onRetry={() => {
              setError("");
              setVersion((v) => v + 1);
            }}
            retryLabel="Tải lại"
          />
        )}

        {isOpen ? (
          <ChatComposer
            value={text}
            onChange={setText}
            onSubmit={() => void sendMessage()}
            label={`Tin nhắn gửi ${selected.peerAlias}`}
            pending={sending}
            hint="Enter để gửi, Shift+Enter xuống dòng. Không gửi số điện thoại, email hay liên kết cá nhân."
          />
        ) : (
          !blocked && (
            <p
              role="status"
              className="rounded-md bg-surface-sunken px-3 py-2.5 text-sm text-muted"
            >
              {selected.status === "EXPIRED"
                ? "Kênh đã hết 7 ngày và chuyển sang chỉ đọc."
                : "Kênh đã đóng, chỉ còn xem lại lịch sử."}
            </p>
          )
        )}
      </section>

      <ConfirmDialog
        open={closeConfirmOpen}
        onClose={() => {
          if (!actionBusy) setCloseConfirmOpen(false);
        }}
        onConfirm={() => void confirmClose()}
        title="Đóng kênh kết nối này?"
        description="Cả hai bên sẽ không gửi thêm tin được. Lịch sử vẫn xem lại được tới hết hạn lưu."
        confirmLabel="Đóng kênh 7 ngày"
        cancelLabel="Giữ mở"
        irreversible
        loading={actionBusy}
      />

      <ConfirmDialog
        open={blockConfirmOpen}
        onClose={() => {
          if (!actionBusy) setBlockConfirmOpen(false);
        }}
        onConfirm={() => void confirmBlock()}
        title={`Chặn ${selected.peerAlias}?`}
        description="Hai bạn sẽ không trao đổi được nữa và không được ghép lại ở các phiên sau."
        confirmLabel="Chặn bí danh này"
        cancelLabel="Hủy"
        irreversible
        loading={actionBusy}
      />

      {reportTarget && (
        <ReportDialog
          key={reportTarget.id}
          open
          author={reportTarget.author}
          excerpt={reportTarget.text}
          onClose={() => setReportTarget(null)}
          onSubmit={submitReport}
        />
      )}
    </div>
  );
}
