"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

import {
  Button,
  ConfirmDialog,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import { type ActionMenuItem } from "@/components/drop/chat/action-menu";
import { BlockedNotice, ChannelHeader, SourceLine } from "@/components/drop/chat/channel-parts";
import { ChatComposer } from "@/components/drop/chat/chat-composer";
import { ChatLog } from "@/components/drop/chat/chat-log";
import {
  codePointLength,
  describeTimeLeft,
  formatShortDateTime,
  type ChatMessageView,
} from "@/components/drop/chat/chat-model";
import { requestPortalJson as api } from "@/lib/portal/api-client";
import { realtimeOrigin } from "@/lib/portal/realtime-origin";

import {
  FEED_MESSAGE_MAX_LENGTH,
  FEED_REVEAL_WINDOW_MS,
  FEED_STATUS_LABELS,
  canChangeRevealChoice,
  canSendFeedMessage,
  computeServerOffsetMs,
  describeConnectionTime,
  describeFeedChannelClock,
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
  const outgoingRef = useRef({ text: "", clientMsgId: "" });
  const blockedRef = useRef(false);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [detail, setDetail] = useState<FeedConnectionDetail>();
  const [messages, setMessages] = useState<FeedMessageItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [connected, setConnected] = useState(false);
  const [realtimeFailed, setRealtimeFailed] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [terminalError, setTerminalError] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [revealBusy, setRevealBusy] = useState(false);
  const [revealConfirmOpen, setRevealConfirmOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const detailSequence = useRef(0);
  const syncDetail = useCallback(async () => {
    if (blockedRef.current) return null;
    const seq = ++detailSequence.current;
    const r = await api<FeedConnectionDetail>(base);
    if (seq !== detailSequence.current || blockedRef.current) return null;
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
    if (blockedRef.current) return;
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
        setRealtimeFailed(false);
        await syncDetail();
        await syncLatestMessages();
      } catch {
        if (alive) {
          setConnected(false);
          setRealtimeFailed(true);
        }
      }
    });

    socket.on("disconnect", () => {
      setConnected(false);
      if (alive && !blockedRef.current) setRealtimeFailed(true);
    });
    socket.on("connect_error", () => {
      setConnected(false);
      if (alive) setRealtimeFailed(true);
    });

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
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const pastExpiry =
    detail?.status === "OPEN" &&
    !!detail.expiresAt &&
    nowMs + serverOffsetMs >= Date.parse(detail.expiresAt);
  const expiry = detail?.expiresAt;
  const status = detail?.status;
  useEffect(() => {
    if (terminalError || blocked || !expiry || (status !== "OPEN" && status !== "REVEALED")) return;
    const remaining = Date.parse(expiry) - serverOffsetMs - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setNowMs(Date.now()), remaining);
    return () => window.clearTimeout(timer);
  }, [blocked, expiry, status, terminalError, serverOffsetMs]);

  useEffect(() => {
    if (!pastExpiry || terminalError || blocked) return;
    const timer = window.setTimeout(() => void syncDetail(), 0);
    return () => window.clearTimeout(timer);
  }, [blocked, pastExpiry, syncDetail, terminalError]);

  useEffect(() => {
    if (
      terminalError ||
      blocked ||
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
  }, [blocked, connected, pastExpiry, status, syncDetail, syncLatestMessages, terminalError]);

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
    if (!trimmed || sending || codePointLength(trimmed) > FEED_MESSAGE_MAX_LENGTH) return;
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
    setRevealConfirmOpen(false);
    if (!r.ok) {
      setError(r.problem.message);
      await syncDetail();
      return;
    }
    setNotice(
      r.data.revealed
        ? "Cả hai bạn đã đồng ý xem danh tính. Liên hệ đã được lưu vào Danh bạ."
        : r.data.myRevealChoice
          ? "Đã bật Xem danh tính. Bên kia không biết cho tới khi cũng bật."
          : "Đã tắt Xem danh tính.",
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
    setNotice("Bạn đã rời kênh. Kênh đóng lại với cả hai bên.");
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
    // Kênh bị ẩn với cả hai bên sau khi chặn: ngừng đọc lại, giữ lịch sử đang có ở chế độ chỉ đọc.
    blockedRef.current = true;
    detailSequence.current++;
    setBlocked(true);
    setConnected(false);
    socketRef.current?.disconnect();
  }

  if (terminalError) {
    return (
      <NotFoundState
        headingLevel={1}
        title="Không mở được kênh này"
        description={`${terminalError} Kênh có thể đã đóng hoặc bạn không còn trong kênh.`}
        backHref="/connections"
        backLabel="Về danh sách kết nối"
        className="mx-auto max-w-3xl"
      />
    );
  }

  if (!detail) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <h1 className="sr-only">Kết nối</h1>
        {error ? (
          <ErrorAlert message={error} onRetry={() => void syncDetail()} retryLabel="Tải lại" />
        ) : (
          <LoadingSkeleton variant="lines" count={6} label="Đang tải kênh trò chuyện" />
        )}
      </div>
    );
  }

  const serverNowMs = nowMs > 0 ? nowMs + serverOffsetMs : 0;
  const clock = nowMs > 0 ? describeFeedChannelClock(detail, serverOffsetMs, nowMs) : null;
  const canSend =
    !blocked && serverNowMs > 0
      ? canSendFeedMessage(detail.status, detail.expiresAt, serverNowMs)
      : false;
  const canReveal =
    !blocked && serverNowMs > 0
      ? canChangeRevealChoice(detail.status, detail.choiceDeadlineAt, serverNowMs)
      : false;
  const time = describeConnectionTime(detail, serverNowMs);
  const revealDeadline = describeTimeLeft(
    detail.choiceDeadlineAt,
    FEED_REVEAL_WINDOW_MS,
    serverNowMs,
    6 * 3_600_000,
  );
  const title =
    detail.revealed && detail.peerIdentity ? detail.peerIdentity.displayName : detail.peerAlias;
  const realtimeState = connected ? "online" : realtimeFailed ? "offline" : "connecting";
  const chatMessages: ChatMessageView[] = messages.map((m) => ({
    id: m.messageId,
    text: m.text,
    author: m.isMine ? "Bạn" : m.alias,
    isMine: m.isMine,
    createdAt: m.createdAt,
  }));
  const hasHistory = detail.status !== "REQUESTED" && detail.status !== "REQUEST_EXPIRED";

  const menuItems: ActionMenuItem[] = [
    ...(canSend || (detail.status === "EXPIRED" && canReveal)
      ? [{ key: "leave", label: "Rời kênh", onSelect: () => setLeaveOpen(true) }]
      : []),
    ...(!blocked
      ? [
          {
            key: "block",
            label: `Chặn ${detail.peerAlias}`,
            tone: "danger" as const,
            onSelect: () => setBlockOpen(true),
          },
        ]
      : []),
  ];

  return (
    <div data-connection={realtimeState} className="mx-auto flex max-w-3xl flex-col gap-4">
      <ChannelHeader
        backHref="/connections"
        backLabel="Về danh sách kết nối"
        title={title}
        meta={
          <p
            role={clock ? "timer" : undefined}
            aria-label={clock?.spokenText}
            tabIndex={clock ? 0 : undefined}
            className="w-fit rounded-sm"
          >
            <SourceLine source="Bảng tin" snapshot={time.snapshot} fallback={time.fallback} />
          </p>
        }
        badge={
          detail.status !== "OPEN" ? (
            <StatusBadge status={detail.status} label={FEED_STATUS_LABELS[detail.status]} />
          ) : undefined
        }
        timeLeft={time.snapshot}
        menuLabel={`Thao tác với kênh của ${detail.peerAlias}`}
        menuItems={menuItems}
      />

      {blocked && (
        <BlockedNotice
          alias={detail.peerAlias}
          backHref="/connections"
          backLabel="Về danh sách kết nối"
        />
      )}

      {!blocked && detail.revealed && detail.peerIdentity && (
        <section className="ui-pop flex flex-col gap-3 rounded-lg border border-success bg-success-subtle p-4">
          <h2 className="flex items-center gap-2 text-base text-success">
            <Icon name="check" />
            Hai bạn đã xem danh tính nhau
          </h2>
          <dl className="grid gap-2 rounded-md bg-surface p-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted">Họ tên</dt>
              <dd className="font-semibold text-text">{detail.peerIdentity.displayName}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Trường</dt>
              <dd className="text-text">{detail.peerIdentity.university ?? "Chưa rõ"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted">Email liên hệ</dt>
              <dd className="break-all text-text">{detail.peerIdentity.contactEmail}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-text">
            <p className="min-w-0 flex-1">
              Tạo đội mới rồi mời bạn ấy bằng mã mời. Liên hệ này đã có trong{" "}
              <Link
                href={{ pathname: "/connections", query: { tab: "contacts" } }}
                className="font-medium text-primary underline underline-offset-4"
              >
                Danh bạ
              </Link>
              .
            </p>
            <Link href={{ pathname: "/teams/new" }} className={actionStyles("primary", "sm")}>
              Tạo đội mới
            </Link>
          </div>
        </section>
      )}

      {!blocked && !detail.revealed && canReveal && (
        <section
          aria-labelledby="xem-danh-tinh"
          className={cx(
            "flex flex-col gap-2 rounded-lg border p-3 sm:p-4",
            clock?.showReminder12h
              ? "border-warning-strong bg-warning-subtle"
              : "border-primary/30 bg-primary-subtle",
          )}
        >
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <h2 id="xem-danh-tinh" className="text-base text-text">
                Xem danh tính nhau?
              </h2>
              <p className="text-sm text-text">
                Cả hai cùng bật thì thấy họ tên, trường, email.{" "}
                {revealDeadline && revealDeadline.tone !== "expired" && (
                  <strong
                    className={clock?.showReminder12h ? "text-warning" : "font-semibold text-text"}
                  >
                    {revealDeadline.text.replace(/^còn/u, "Còn")} để chọn.
                  </strong>
                )}
              </p>
              <p role="status" className="mt-0.5 text-sm text-muted">
                {detail.myRevealChoice
                  ? "Bạn đã bật. Bên kia không biết cho tới khi cũng bật."
                  : "Bạn chưa bật."}
              </p>
            </div>
            <Button
              variant={detail.myRevealChoice ? "secondary" : "primary"}
              size="sm"
              loading={revealBusy}
              onClick={() =>
                detail.myRevealChoice ? void toggleReveal(false) : setRevealConfirmOpen(true)
              }
            >
              {revealBusy ? "Đang lưu…" : detail.myRevealChoice ? "Tắt" : "Bật"}
            </Button>
          </div>
          <details className="text-sm text-muted">
            <summary className="inline-flex min-h-8 cursor-pointer items-center font-medium text-primary pointer-coarse:min-h-touch">
              Cách hoạt động
            </summary>
            <p className="pt-1">
              Bật bất kỳ lúc nào trong 72 giờ trò chuyện hoặc 24 giờ sau đó. Bạn tắt được khi bên
              kia chưa bật. Khi cả hai cùng bật, hai bạn thấy họ tên, trường và email trường của
              nhau; ai chưa có email trường thì chia sẻ email đăng nhập. Hạn chót chọn:{" "}
              {formatShortDateTime(detail.choiceDeadlineAt)}.
            </p>
          </details>
        </section>
      )}

      {!blocked && !detail.revealed && !canReveal && hasHistory && detail.status !== "OPEN" && (
        <p className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-muted">
          Đã hết hạn chọn Xem danh tính.
        </p>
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
        {canSend && realtimeState === "offline" && (
          <p role="status" className="flex items-center gap-2 text-sm text-muted">
            <Icon name="clock" />
            Tin nhắn mới có thể đến chậm vài giây.
          </p>
        )}

        <ChatLog
          messages={chatMessages}
          label={`Tin nhắn với ${detail.peerAlias}`}
          className="h-[clamp(18rem,calc(100dvh-24rem),40rem)]"
          older={{
            hasOlder: Boolean(nextCursor),
            loading: loadingOlder,
            onLoad: () => void loadOlder(),
          }}
          emptyState={
            hasHistory ? (
              <>
                <span className="block font-medium text-text">Chưa có tin nhắn nào</span>
                {canSend
                  ? "Chào một câu để bắt đầu. Danh tính chỉ hiện khi cả hai cùng bật."
                  : null}
              </>
            ) : (
              <>
                <span className="block font-medium text-text">
                  {detail.status === "REQUESTED"
                    ? "Yêu cầu đang chờ trả lời"
                    : "Yêu cầu đã hết hạn"}
                </span>
                {detail.status === "REQUESTED"
                  ? "Kênh trò chuyện mở khi yêu cầu được chấp nhận."
                  : "Kênh trò chuyện không được mở."}
              </>
            )
          }
        />

        {error && (
          <ErrorAlert
            message={error}
            onRetry={() => void syncDetail()}
            retryLabel="Đồng bộ lại"
            blocking={false}
          />
        )}

        {canSend ? (
          <ChatComposer
            value={draft}
            onChange={setDraft}
            onSubmit={() => void sendMessage()}
            label={`Tin nhắn gửi ${detail.peerAlias}`}
            maxLength={FEED_MESSAGE_MAX_LENGTH}
            pending={sending}
            hint="Enter để gửi, Shift+Enter xuống dòng."
          />
        ) : (
          !blocked &&
          hasHistory && (
            <p
              role="status"
              className="rounded-md bg-surface-sunken px-3 py-2.5 text-sm text-muted"
            >
              {detail.status === "EXPIRED"
                ? "Kênh đã hết 72 giờ và chuyển sang chỉ đọc."
                : "Kênh không còn nhận tin nhắn mới."}
            </p>
          )
        )}
      </section>

      <ConfirmDialog
        open={revealConfirmOpen}
        onClose={() => {
          if (!revealBusy) setRevealConfirmOpen(false);
        }}
        onConfirm={() => void toggleReveal(true)}
        title="Bật Xem danh tính?"
        description="Nếu bên kia cũng đã bật, hai bạn thấy họ tên, trường và email của nhau ngay và không ẩn lại được. Khi bên kia chưa bật, bạn vẫn tắt được."
        confirmLabel="Bật Xem danh tính"
        cancelLabel="Để sau"
        loading={revealBusy}
      />

      <ConfirmDialog
        open={leaveOpen}
        onClose={() => {
          if (!actionBusy) setLeaveOpen(false);
        }}
        onConfirm={() => void confirmLeave()}
        title="Rời kênh trò chuyện?"
        description="Kênh sẽ đóng với cả hai bên và không gửi thông báo từ chối tới bên kia."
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
        title={`Chặn ${detail.peerAlias}?`}
        description="Kênh này sẽ bị ẩn và hai bạn không tương tác ẩn danh với nhau được nữa."
        confirmLabel="Chặn bí danh này"
        cancelLabel="Hủy"
        irreversible
        loading={actionBusy}
      />
    </div>
  );
}
