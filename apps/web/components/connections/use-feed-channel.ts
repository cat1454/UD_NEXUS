"use client";
// Dữ liệu và thao tác của một kênh trao đổi 72 giờ từ Bảng tin, dùng chung cho trang đầy đủ
// (/connections/[id]) và khung trò chuyện nổi. Cách nhận tin giữ nguyên: Socket.IO namespace
// `/connections` (join_channel FEED), đọc lại API-162/API-65 khi có sự kiện, và hỏi lại mỗi 5 giây khi
// mất kết nối hoặc vừa qua hạn. Bản sao gần nhất của mỗi kênh được giữ trong bộ nhớ của tab để khung
// nổi (gắn lại sau mỗi lần chuyển trang) và trang đầy đủ hiện ngay tin cũ trong lúc đồng bộ lại.
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

import {
  codePointLength,
  describeTimeLeft,
  type ChatMessageView,
} from "@/components/drop/chat/chat-model";
import { useMarkChannelRead } from "@/components/chat-dock/use-mark-read";
import { requestPortalJson as api } from "@/lib/portal/api-client";
import {
  grantChatHistoryConsent,
  isChatHistoryConsentError,
} from "@/lib/portal/chat-history-consent";
import { realtimeOrigin } from "@/lib/portal/realtime-origin";

import {
  FEED_MESSAGE_MAX_LENGTH,
  FEED_REVEAL_WINDOW_MS,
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

interface FeedSnapshot {
  readonly detail?: FeedConnectionDetail;
  readonly messages: readonly FeedMessageItem[];
  readonly nextCursor: string | null;
  readonly serverOffsetMs: number;
}

/** Bản sao gần nhất theo kênh, chỉ sống trong tab hiện tại (không lưu xuống đĩa). */
const snapshots = new Map<string, FeedSnapshot>();

export type RealtimeState = "online" | "offline" | "connecting";

export interface ChannelViewOptions {
  /** Kênh đang hiện cho người xem (khung nổi không thu nhỏ): mới đánh dấu đã đọc (T-367). */
  readonly isActive?: boolean;
}

export function useFeedChannel(connectionId: string, { isActive = true }: ChannelViewOptions = {}) {
  const base = `/api/v1/connections/${connectionId}`;
  const cached = typeof window === "undefined" ? undefined : snapshots.get(connectionId);
  const socketRef = useRef<Socket | null>(null);
  const outgoingRef = useRef({ text: "", clientMsgId: "" });
  const blockedRef = useRef(false);
  const [serverOffsetMs, setServerOffsetMs] = useState(cached?.serverOffsetMs ?? 0);
  const [detail, setDetail] = useState<FeedConnectionDetail | undefined>(cached?.detail);
  const [messages, setMessages] = useState<FeedMessageItem[]>(() => [...(cached?.messages ?? [])]);
  const [nextCursor, setNextCursor] = useState<string | null>(cached?.nextCursor ?? null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  /** Lịch sử đã đọc được hay chưa: chỉ nói "chưa có tin nhắn" khi máy chủ đã trả lời. */
  const [historyLoaded, setHistoryLoaded] = useState(cached !== undefined);
  const [historyError, setHistoryError] = useState("");
  const [connected, setConnected] = useState(false);
  const [realtimeFailed, setRealtimeFailed] = useState(false);
  // Có bản sao (chỉ trên trình duyệt) thì lấy giờ ngay để ô soạn tin không nháy sang "chỉ đọc".
  const [nowMs, setNowMs] = useState(() => (cached ? Date.now() : 0));
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [consentBusy, setConsentBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [terminalError, setTerminalError] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [revealBusy, setRevealBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);

  // Ghi bản sao mới nhất để lần gắn sau (chuyển trang, mở trang đầy đủ) hiện ngay.
  useEffect(() => {
    if (!detail) return;
    if (!historyLoaded) return;
    snapshots.set(connectionId, { detail, messages, nextCursor, serverOffsetMs });
  }, [connectionId, detail, historyLoaded, messages, nextCursor, serverOffsetMs]);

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
        snapshots.delete(connectionId);
        socketRef.current?.disconnect();
        return null;
      }
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      return null;
    }
    const clientNow = Date.now();
    setServerOffsetMs(computeServerOffsetMs(r.data.serverTime, clientNow));
    setNowMs(clientNow);
    setDetail(r.data);
    setError("");
    setErrorCode(null);
    setTerminalError("");
    return r.data;
  }, [base, connectionId]);

  const syncLatestMessages = useCallback(async () => {
    if (blockedRef.current) return;
    const r = await api<MessagesResponse>(`${base}/messages?size=30`);
    if (blockedRef.current) return;
    if (!r.ok) {
      setHistoryError(r.problem.message);
      return;
    }
    setHistoryError("");
    setHistoryLoaded(true);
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

    // Bản sao trong bộ nhớ cần mốc giờ ngay để hiện thời gian còn lại trước khi API trả lời.
    const first = window.setTimeout(() => {
      if (alive) setNowMs((old) => old || Date.now());
    }, 0);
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
      window.clearTimeout(first);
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
      setErrorCode(r.problem.code ?? null);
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
    setErrorCode(null);
    const r = await api<FeedMessageItem>(`${base}/messages`, {
      method: "POST",
      body: outgoingRef.current,
    });
    setSending(false);
    if (!r.ok) {
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      return;
    }
    setMessages((prev) => mergeFeedMessages(prev, [r.data]));
    setDraft("");
    outgoingRef.current = { text: "", clientMsgId: "" };
  }

  async function acceptChatHistoryConsent(): Promise<boolean> {
    if (consentBusy) return false;
    setConsentBusy(true);
    const r = await grantChatHistoryConsent();
    setConsentBusy(false);
    if (!r.ok) {
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      return false;
    }
    setError("");
    setErrorCode(null);
    setNotice("Đã đồng ý lưu lịch sử thảo luận.");
    if (draft.trim() !== "") {
      await sendMessage();
    } else {
      await syncDetail();
    }
    return true;
  }

  /** Bật hoặc tắt Xem danh tính; trả `true` khi máy chủ đã lưu. */
  async function toggleReveal(reveal: boolean): Promise<boolean> {
    if (revealBusy) return false;
    setRevealBusy(true);
    setError("");
    setErrorCode(null);
    const r = await api<RevealResponse>(`${base}/reveal-choice`, {
      method: "PUT",
      body: { reveal },
    });
    setRevealBusy(false);
    if (!r.ok) {
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      await syncDetail();
      return false;
    }
    setNotice(
      r.data.revealed
        ? "Cả hai bạn đã đồng ý xem danh tính. Liên hệ đã được lưu vào Danh bạ."
        : r.data.myRevealChoice
          ? "Đã bật Xem danh tính. Bên kia không biết cho tới khi cũng bật."
          : "Đã tắt Xem danh tính.",
    );
    await syncDetail();
    return true;
  }

  async function leave(): Promise<boolean> {
    setActionBusy(true);
    const r = await api(`${base}/leave`, { method: "POST" });
    setActionBusy(false);
    if (!r.ok) {
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      return false;
    }
    setNotice("Bạn đã rời kênh. Kênh đóng lại với cả hai bên.");
    await syncDetail();
    return true;
  }

  async function block(): Promise<boolean> {
    if (!detail) return false;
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
    if (!r.ok) {
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      return false;
    }
    // Kênh bị ẩn với cả hai bên sau khi chặn: ngừng đọc lại, giữ lịch sử đang có ở chế độ chỉ đọc.
    blockedRef.current = true;
    detailSequence.current++;
    snapshots.delete(connectionId);
    setBlocked(true);
    setConnected(false);
    socketRef.current?.disconnect();
    return true;
  }

  const serverNowMs = nowMs > 0 ? nowMs + serverOffsetMs : 0;
  const clock =
    detail && nowMs > 0 ? describeFeedChannelClock(detail, serverOffsetMs, nowMs) : null;
  const canSend =
    !!detail && !blocked && serverNowMs > 0
      ? canSendFeedMessage(detail.status, detail.expiresAt, serverNowMs)
      : false;
  const canReveal =
    !!detail && !blocked && serverNowMs > 0
      ? canChangeRevealChoice(detail.status, detail.choiceDeadlineAt, serverNowMs)
      : false;
  const time = detail ? describeConnectionTime(detail, serverNowMs) : null;
  const revealDeadline = detail
    ? describeTimeLeft(detail.choiceDeadlineAt, FEED_REVEAL_WINDOW_MS, serverNowMs, 6 * 3_600_000)
    : null;
  const title = detail
    ? detail.revealed && detail.peerIdentity
      ? detail.peerIdentity.displayName
      : detail.peerAlias
    : "";
  const realtimeState: RealtimeState = connected
    ? "online"
    : realtimeFailed
      ? "offline"
      : "connecting";
  const chatMessages: ChatMessageView[] = messages.map((m) => ({
    id: m.messageId,
    text: m.text,
    author: m.isMine ? "Bạn" : m.alias,
    isMine: m.isMine,
    createdAt: m.createdAt,
  }));
  const hasHistory =
    !!detail && detail.status !== "REQUESTED" && detail.status !== "REQUEST_EXPIRED";

  useMarkChannelRead(detail ? base : null, messages.at(-1)?.messageId, isActive);

  return {
    detail,
    error,
    errorCode,
    needsChatHistoryConsent: isChatHistoryConsentError(errorCode),
    consentBusy,
    acceptChatHistoryConsent,
    setError,
    notice,
    terminalError,
    draft,
    setDraft,
    sending,
    revealBusy,
    actionBusy,
    blocked,
    nextCursor,
    loadingOlder,
    serverNowMs,
    clock,
    canSend,
    canReveal,
    time,
    revealDeadline,
    title,
    realtimeState,
    chatMessages,
    hasHistory,
    historyLoaded,
    historyError,
    syncDetail,
    syncLatestMessages,
    loadOlder,
    sendMessage,
    toggleReveal,
    leave,
    block,
  };
}

export type FeedChannelState = ReturnType<typeof useFeedChannel>;
