"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

import { ConfirmDialog, ErrorAlert, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { requestPortalJson as api } from "@/lib/portal/api-client";
import { realtimeOrigin } from "@/lib/portal/realtime-origin";

import {
  FEED_MESSAGE_MAX_LENGTH,
  FEED_STATUS_LABELS,
  canChangeRevealChoice,
  canSendFeedMessage,
  computeServerOffsetMs,
  describeFeedChannelClock,
  formatFeedDateTimeGmt7,
  mergeFeedMessages,
  type FeedConnectionDetail,
  type FeedMessageItem,
} from "./connection-model";

interface MessagesResponse {
  readonly data: FeedMessageItem[];
  readonly nextCursor: string | null;
}

interface RevealResponse {
  readonly myRevealChoice: boolean;
  readonly revealed: boolean;
  readonly peerIdentity?: FeedConnectionDetail["peerIdentity"];
}

export function FeedConnectionChannel({ connectionId }: { readonly connectionId: string }) {
  const base = `/api/v1/connections/${connectionId}`;
  const socketRef = useRef<Socket | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const outgoingRef = useRef({ text: "", clientMsgId: "" });
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [detail, setDetail] = useState<FeedConnectionDetail>();
  const [messages, setMessages] = useState<FeedMessageItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [connected, setConnected] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [terminalError, setTerminalError] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [revealBusy, setRevealBusy] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const detailSequence = useRef(0);
  const syncDetail = useCallback(async () => {
    const seq = ++detailSequence.current;
    const r = await api<FeedConnectionDetail>(base);
    if (seq !== detailSequence.current) return;
    if (!r.ok) {
      if (r.status === 401 || r.status === 403 || r.status === 404) {
        setTerminalError(r.problem.message);
        setDetail(undefined);
        socketRef.current?.disconnect();
        return null;
      }
      setError(r.problem.message);
      return null;
    }
    const clientNow = Date.now();
    setServerOffsetMs(computeServerOffsetMs(r.data.serverTime, clientNow));
    setNowMs(clientNow);
    setDetail(r.data);
    setError("");
    setTerminalError("");
    return r.data;
  }, [base]);

  const syncLatestMessages = useCallback(async () => {
    const r = await api<MessagesResponse>(`${base}/messages?size=30`);
    if (!r.ok) return;
    setMessages((prev) => mergeFeedMessages(prev, r.data.data));
    setNextCursor((old) => old ?? r.data.nextCursor);
  }, [base]);

  useEffect(() => {
    let alive = true;
    const socket = io(`${realtimeOrigin()}/connections`, {
      transports: ["websocket"],
      withCredentials: true,
    });
    socketRef.current = socket;

    async function bootstrap() {
      const loaded = await syncDetail();
      if (!alive || !loaded) return;
      if (loaded.status !== "REQUESTED" && loaded.status !== "REQUEST_EXPIRED") {
        await syncLatestMessages();
      }
    }

    socket.on("connect", async () => {
      try {
        const reply: unknown = await socket.timeout(6000).emitWithAck("join_channel", {
          channelType: "FEED",
          channelId: connectionId,
        });
        if (!alive || !socket.connected) return;
        if (reply && typeof reply === "object" && "errorCode" in reply) {
          // Kênh CLOSED / REQUESTED / REQUEST_EXPIRED không vào phòng realtime; giữ chế độ đọc REST sạch.
          setConnected(false);
          await syncDetail();
          return;
        }
        setConnected(true);
        await syncDetail();
        await syncLatestMessages();
      } catch {
        if (alive) setConnected(false);
      }
    });

    socket.on("disconnect", () => setConnected(false));
    socket.on("connect_error", () => setConnected(false));

    socket.on(
      "channel_message_created",
      (payload: {
        channelType?: string;
        channelId?: string;
        messageId?: string;
        alias?: string;
        text?: string;
        createdAt?: string;
      }) => {
        if (payload?.channelType !== "FEED") return;
        if (payload.channelId?.toLowerCase() !== connectionId.toLowerCase()) return;
        if (!payload.messageId || !payload.text || !payload.createdAt || !payload.alias) {
          void syncLatestMessages();
          return;
        }
        setMessages((prev) => {
          if (prev.some((m) => m.messageId === payload.messageId)) return prev;
          return mergeFeedMessages(prev, [
            {
              messageId: payload.messageId!,
              alias: payload.alias!,
              text: payload.text!,
              createdAt: payload.createdAt!,
              isMine: false,
            },
          ]);
        });
        // Đồng bộ lại API-65 để gắn đúng cờ isMine nếu tin đến từ tab khác của chính mình.
        void syncLatestMessages();
      },
    );

    socket.on(
      "channel_status_changed",
      (payload: { channelType?: string; channelId?: string; status?: string }) => {
        if (payload?.channelType !== "FEED") return;
        if (payload.channelId?.toLowerCase() !== connectionId.toLowerCase()) return;
        // WS-16 chỉ mang trạng thái; luôn đọc lại API-162 để lấy peerIdentity đúng quyền.
        void syncDetail();
      },
    );

    void bootstrap();

    const tick = window.setInterval(() => {
      if (alive) setNowMs(Date.now());
    }, 15_000);

    function handleVisibility() {
      if (document.visibilityState === "visible") {
        setNowMs(Date.now());
        void syncDetail();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      alive = false;
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", handleVisibility);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [connectionId, syncDetail, syncLatestMessages]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages.length]);

  const pastExpiry =
    detail?.status === "OPEN" &&
    !!detail.expiresAt &&
    nowMs + serverOffsetMs >= Date.parse(detail.expiresAt);
  const expiry = detail?.expiresAt;
  const status = detail?.status;
  useEffect(() => {
    if (terminalError || !expiry || (status !== "OPEN" && status !== "REVEALED")) return;
    const remaining = Date.parse(expiry) - serverOffsetMs - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setNowMs(Date.now()), remaining);
    return () => window.clearTimeout(timer);
  }, [expiry, status, terminalError, serverOffsetMs]);

  useEffect(() => {
    if (!pastExpiry || terminalError) return;
    const timer = window.setTimeout(() => void syncDetail(), 0);
    return () => window.clearTimeout(timer);
  }, [pastExpiry, syncDetail, terminalError]);

  useEffect(() => {
    if (
      terminalError ||
      status === "CLOSED" ||
      status === "REQUEST_EXPIRED" ||
      (connected && !pastExpiry)
    )
      return;
    let alive = true;
    let timer = window.setTimeout(() => void poll(), 5000);
    async function poll() {
      const fresh = await syncDetail();
      if (!alive) return;
      if (!connected && fresh && ["OPEN", "EXPIRED", "REVEALED"].includes(fresh.status))
        await syncLatestMessages();
      if (alive) timer = window.setTimeout(() => void poll(), 5000);
    }
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [connected, pastExpiry, status, syncDetail, syncLatestMessages, terminalError]);

  async function loadOlder() {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    const r = await api<MessagesResponse>(
      `${base}/messages?size=30&before=${encodeURIComponent(nextCursor)}`,
    );
    setLoadingOlder(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setMessages((prev) => mergeFeedMessages(prev, r.data.data));
    setNextCursor(r.data.nextCursor);
  }

  async function sendMessage() {
    const trimmed = draft.trim();
    if (!trimmed || sending || Array.from(trimmed).length > FEED_MESSAGE_MAX_LENGTH) return;
    if (outgoingRef.current.text !== trimmed) {
      outgoingRef.current = { text: trimmed, clientMsgId: crypto.randomUUID() };
    }
    setSending(true);
    setError("");
    const r = await api<FeedMessageItem>(`${base}/messages`, {
      method: "POST",
      body: outgoingRef.current,
    });
    setSending(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setMessages((prev) => mergeFeedMessages(prev, [r.data]));
    setDraft("");
    outgoingRef.current = { text: "", clientMsgId: "" };
  }

  async function toggleReveal(reveal: boolean) {
    if (revealBusy) return;
    setRevealBusy(true);
    setError("");
    const r = await api<RevealResponse>(`${base}/reveal-choice`, {
      method: "PUT",
      body: { reveal },
    });
    setRevealBusy(false);
    if (!r.ok) {
      setError(r.problem.message);
      await syncDetail();
      return;
    }
    setNotice(
      r.data.revealed
        ? "Cả hai bạn đã đồng ý Xem danh tính. Thông tin liên hệ đã được lưu."
        : r.data.myRevealChoice
          ? "Đã ghi nhận lựa chọn Xem danh tính (ẩn với đối phương). Bạn có thể hủy nếu bên kia chưa chọn."
          : "Đã hủy lựa chọn Xem danh tính.",
    );
    await syncDetail();
  }

  async function confirmLeave() {
    setActionBusy(true);
    const r = await api(`${base}/leave`, { method: "POST" });
    setActionBusy(false);
    setLeaveOpen(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setNotice("Bạn đã rời kênh trao đổi.");
    await syncDetail();
  }

  async function confirmBlock() {
    if (!detail) return;
    setActionBusy(true);
    const r = await api("/api/v1/alias-blocks", {
      method: "POST",
      body: {
        contextType: "FEED_CONNECTION",
        contextId: connectionId,
        alias: detail.peerAlias,
      },
    });
    setActionBusy(false);
    setBlockOpen(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    detailSequence.current++;
    setTerminalError(`Đã chặn bí danh ${detail.peerAlias}. Kênh trao đổi đã bị ẩn.`);
    socketRef.current?.disconnect();
  }

  if (terminalError) {
    return (
      <section className="mx-auto max-w-2xl space-y-4 px-4 py-8">
        <ErrorAlert title="Không thể truy cập kênh" message={terminalError} />
        <Link href={{ pathname: "/connections" }} className={actionStyles("primary", "sm")}>
          Về danh sách Kết nối
        </Link>
      </section>
    );
  }

  const serverNowMs = nowMs > 0 ? nowMs + serverOffsetMs : 0;
  const clock =
    detail && nowMs > 0 ? describeFeedChannelClock(detail, serverOffsetMs, nowMs) : null;
  const canSend =
    detail && serverNowMs > 0
      ? canSendFeedMessage(detail.status, detail.expiresAt, serverNowMs)
      : false;
  const canReveal =
    detail && serverNowMs > 0
      ? canChangeRevealChoice(detail.status, detail.choiceDeadlineAt, serverNowMs)
      : false;
  const draftLen = Array.from(draft).length;

  return (
    <section className="mx-auto max-w-5xl space-y-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-text sm:text-2xl">
              {detail?.revealed && detail.peerIdentity
                ? detail.peerIdentity.displayName
                : (detail?.peerAlias ?? "Kênh trao đổi Bảng tin")}
            </h1>
            {detail && (
              <StatusBadge status={detail.status} label={FEED_STATUS_LABELS[detail.status]} />
            )}
          </div>
          <p className="text-sm text-muted">
            {connected ? "Đang kết nối thời gian thực" : "Chế độ đồng bộ qua API (đang chờ socket)"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {clock && (
            <span
              role="timer"
              tabIndex={0}
              aria-label={clock.spokenText}
              className={`rounded-md border px-3 py-2 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                clock.showReminder12h
                  ? "border-warning-strong bg-warning-subtle text-warning"
                  : "border-border bg-surface-sunken text-text"
              }`}
            >
              {clock.remainingText}
            </span>
          )}
          <Link href={{ pathname: "/connections" }} className={actionStyles("secondary", "sm")}>
            Danh sách kênh
          </Link>
        </div>
      </header>

      {clock?.showReminder12h && detail?.status === "OPEN" && (
        <div
          role="status"
          className="rounded-lg border border-warning-strong bg-warning-subtle px-4 py-3 text-sm text-text"
        >
          <strong>Nhắc nhở:</strong> Kênh trao đổi sắp hết 72 giờ ({clock.remainingText}). Hãy quyết
          định có bật <strong>Xem danh tính</strong> hay không trước khi hết hạn.
        </div>
      )}

      {notice && (
        <p
          role="status"
          className="rounded-md border border-border bg-surface-sunken px-3 py-2 text-sm text-text"
        >
          {notice}
        </p>
      )}

      {error && (
        <ErrorAlert
          message={error}
          onRetry={() => void syncDetail()}
          retryLabel="Đồng bộ lại"
          blocking={false}
        />
      )}

      {!detail && !error && (
        <p role="status" className="text-sm text-muted">
          Đang tải kênh trao đổi…
        </p>
      )}

      {detail && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <span className="text-sm font-medium text-muted">
                Trò chuyện 1-1 ẩn danh (tối đa 72 giờ)
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={actionStyles("secondary", "sm")}
                  onClick={() => setBlockOpen(true)}
                >
                  Chặn bí danh
                </button>
                {(canSend || (detail.status === "EXPIRED" && canReveal)) && (
                  <button
                    type="button"
                    className={actionStyles("secondary", "sm")}
                    onClick={() => setLeaveOpen(true)}
                  >
                    Rời kênh
                  </button>
                )}
              </div>
            </div>

            {nextCursor && (
              <div className="text-center">
                <button
                  type="button"
                  className={actionStyles("secondary", "sm")}
                  disabled={loadingOlder}
                  onClick={() => void loadOlder()}
                >
                  {loadingOlder ? "Đang tải…" : "Tải tin nhắn cũ hơn"}
                </button>
              </div>
            )}

            <div
              ref={logRef}
              role="log"
              aria-label="Luồng tin nhắn kênh Bảng tin"
              tabIndex={0}
              className="max-h-[52vh] space-y-3 overflow-y-auto rounded-lg border border-border bg-surface-sunken/40 p-3 max-md:h-[clamp(10rem,100svh_-_40rem,26rem)] md:min-h-[16rem]"
            >
              {messages.length === 0 && (
                <p className="text-sm text-muted">
                  Hãy bắt đầu trao đổi! Danh tính chỉ hiển thị khi cả hai cùng chọn Xem danh tính.
                </p>
              )}
              {messages.map((m) => (
                <article
                  key={m.messageId}
                  className={
                    m.isMine
                      ? "ml-auto w-fit max-w-[90%] rounded-lg border border-border bg-surface-sunken p-3 text-sm"
                      : "w-fit max-w-[90%] rounded-lg border border-border bg-surface p-3 text-sm"
                  }
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <strong className="text-text">{m.isMine ? "Bạn" : m.alias}</strong>
                    <span>{formatFeedDateTimeGmt7(m.createdAt)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-text">{m.text}</p>
                </article>
              ))}
            </div>

            {canSend ? (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage();
                }}
              >
                <div className="flex gap-2">
                  <input
                    aria-label="Tin nhắn kênh Bảng tin"
                    className="min-w-0 flex-1 rounded-md border border-border bg-surface p-3 text-base text-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-focus-ring/40"
                    value={draft}
                    readOnly={sending}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Nhập tin nhắn ẩn danh…"
                  />
                  <button
                    type="submit"
                    className={actionStyles("primary")}
                    disabled={sending || !draft.trim() || draftLen > FEED_MESSAGE_MAX_LENGTH}
                  >
                    Gửi
                  </button>
                </div>
                <p className="text-xs text-muted">
                  {draftLen}/{FEED_MESSAGE_MAX_LENGTH} ký tự · Nhấn Enter để gửi.
                </p>
              </form>
            ) : (
              <p
                role="status"
                className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-muted"
              >
                {detail.status === "EXPIRED"
                  ? "Kênh đã hết 72 giờ và chuyển sang chế độ chỉ đọc. Bạn vẫn có thể chọn Xem danh tính trong 24 giờ sau khi hết hạn."
                  : "Kênh không còn nhận tin nhắn mới."}
              </p>
            )}
          </div>

          <aside className="space-y-4">
            {detail.revealed && detail.peerIdentity ? (
              <section className="space-y-3 rounded-xl border border-success bg-success-subtle p-5">
                <h2 className="text-base font-semibold text-success">
                  Hai bạn đã xem danh tính nhau
                </h2>
                <dl className="space-y-2 rounded-lg bg-surface p-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted">Họ tên</dt>
                    <dd className="font-semibold text-text">{detail.peerIdentity.displayName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Trường</dt>
                    <dd className="text-text">{detail.peerIdentity.university ?? "Chưa rõ"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Email liên hệ</dt>
                    <dd className="font-mono text-xs text-text break-all">
                      {detail.peerIdentity.contactEmail}
                    </dd>
                  </div>
                </dl>
                <p className="text-xs text-text">
                  Liên hệ này đã được lưu trong mục{" "}
                  <Link href={{ pathname: "/connections" }} className="underline">
                    Liên hệ đã định danh
                  </Link>
                  .
                </p>
                <div className="space-y-2 rounded-lg border border-border bg-surface p-3 text-xs text-muted">
                  <p>
                    Tính năng tạo đội trực tiếp từ liên hệ (<code>API-68</code>) thuộc issue{" "}
                    <strong>#123</strong> đang mở. Bạn có thể tạo đội mới thủ công và mời qua mã
                    mời.
                  </p>
                  <Link href={{ pathname: "/teams/new" }} className={actionStyles("primary", "sm")}>
                    Tạo đội mới
                  </Link>
                </div>
              </section>
            ) : (
              <section className="space-y-3 rounded-xl border border-border bg-surface p-5">
                <h2 className="text-base font-semibold text-text">Xem danh tính</h2>
                <p className="text-sm text-muted">
                  Bật bất kỳ lúc nào trong 72 giờ hoặc 24 giờ sau khi kênh hết hạn.{" "}
                  <strong className="text-text">Bên kia không biết bạn đã bấm.</strong> Bạn hủy được
                  khi bên kia chưa chọn. Khi cả hai đồng ý, bạn chia sẻ họ tên, trường và email
                  trường. Nếu chưa có email trường, hệ thống sẽ chia sẻ email đăng nhập.
                </p>
                {detail.choiceDeadlineAt && (
                  <p className="text-xs text-muted">
                    Hạn chót chọn:{" "}
                    <strong>{formatFeedDateTimeGmt7(detail.choiceDeadlineAt)}</strong>
                  </p>
                )}
                {canReveal ? (
                  <div className="space-y-2">
                    <p role="status" className="text-sm font-medium text-text">
                      Trạng thái của bạn:{" "}
                      {detail.myRevealChoice ? "Đã chọn Xem danh tính" : "Chưa chọn"}
                    </p>
                    <button
                      type="button"
                      disabled={revealBusy}
                      className={`${actionStyles(detail.myRevealChoice ? "secondary" : "primary")} w-full`}
                      onClick={() => void toggleReveal(!detail.myRevealChoice)}
                    >
                      {revealBusy
                        ? "Đang lưu…"
                        : detail.myRevealChoice
                          ? "Hủy chọn Xem danh tính"
                          : "Bật Xem danh tính"}
                    </button>
                  </div>
                ) : (
                  <p className="rounded-md bg-surface-sunken px-3 py-2 text-xs text-muted">
                    Cửa sổ chọn Xem danh tính đã đóng.
                  </p>
                )}
              </section>
            )}
          </aside>
        </div>
      )}

      <ConfirmDialog
        open={leaveOpen}
        onClose={() => {
          if (!actionBusy) setLeaveOpen(false);
        }}
        onConfirm={() => void confirmLeave()}
        title="Rời kênh trao đổi?"
        description="Kênh sẽ đóng và không gửi thông báo từ chối tới đối phương."
        confirmLabel="Rời kênh này"
        cancelLabel="Ở lại"
        irreversible
        loading={actionBusy}
      />

      <ConfirmDialog
        open={blockOpen}
        onClose={() => {
          if (!actionBusy) setBlockOpen(false);
        }}
        onConfirm={() => void confirmBlock()}
        title={detail ? `Chặn bí danh ${detail.peerAlias}?` : "Chặn bí danh?"}
        description="Kênh này sẽ bị ẩn và hai bên sẽ không tương tác ẩn danh với nhau nữa."
        confirmLabel="Chặn bí danh này"
        cancelLabel="Hủy"
        irreversible
        loading={actionBusy}
      />
    </section>
  );
}
