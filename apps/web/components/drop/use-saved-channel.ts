"use client";
// Dữ liệu và thao tác của một kênh kết nối 7 ngày sau phiên ghép đội, dùng chung cho trang đầy đủ
// (/saved-connections/[id]) và khung trò chuyện nổi. Cách nhận tin giữ nguyên: đọc API-53 (lọc theo
// savedConnectionId) và API-54 mỗi 5 giây khi kênh còn mở. Bản sao gần nhất của mỗi kênh được giữ trong
// bộ nhớ của tab để khung nổi (gắn lại sau mỗi lần chuyển trang) hiện ngay tin cũ trong lúc đọc lại.
import { useCallback, useEffect, useRef, useState } from "react";

import { useMarkChannelRead } from "@/components/chat-dock/use-mark-read";
import { requestPortalJson as api } from "@/lib/portal/api-client";
import {
  grantChatHistoryConsent,
  isChatHistoryConsentError,
} from "@/lib/portal/chat-history-consent";

import {
  CHAT_MESSAGE_MAX_LENGTH,
  codePointLength,
  describeTimeLeft,
  type ChatMessageView,
} from "./chat/chat-model";

export const SAVED_TOTAL_MS = 7 * 86_400_000;
export const SAVED_WARNING_MS = 24 * 3_600_000;
export const SAVED_SOURCE_LABEL = "Phiên ghép đội";
export const SAVED_CONNECTIONS_URL = "/api/v1/saved-connections";

export interface SavedChannelItem {
  readonly savedConnectionId: string;
  readonly peerAlias: string;
  readonly expiresAt: string;
  readonly status: "OPEN" | "EXPIRED" | "CLOSED";
}

export interface SavedMessage {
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

interface SavedSnapshot {
  readonly channels: readonly SavedChannelItem[];
  readonly messages: readonly SavedMessage[];
  readonly nextCursor: string | null | undefined;
}

const snapshots = new Map<string, SavedSnapshot>();

export function mergeSavedMessages(
  existing: readonly SavedMessage[],
  incoming: readonly SavedMessage[],
): SavedMessage[] {
  const byId = new Map<string, SavedMessage>();
  for (const m of existing) byId.set(m.messageId, m);
  for (const m of incoming) byId.set(m.messageId, m);
  return [...byId.values()].sort(
    (a, b) =>
      Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.messageId.localeCompare(b.messageId),
  );
}

export function savedClosedText(status: SavedChannelItem["status"]): string | undefined {
  if (status === "EXPIRED") return "đã hết 7 ngày, chỉ đọc";
  if (status === "CLOSED") return "đã đóng, chỉ đọc";
  return undefined;
}

/**
 * Trạng thái đúng tại thời điểm `serverNowMs`: kênh máy chủ báo OPEN nhưng đã qua hạn thì coi là hết hạn
 * ngay, không chờ lần đọc sau. `serverNowMs` bằng 0 nghĩa là chưa có đồng hồ, giữ nguyên trạng thái.
 */
export function savedStatusAt(
  channel: Pick<SavedChannelItem, "status" | "expiresAt">,
  serverNowMs: number,
): SavedChannelItem["status"] {
  if (channel.status !== "OPEN" || serverNowMs <= 0) return channel.status;
  return serverNowMs >= Date.parse(channel.expiresAt) ? "EXPIRED" : "OPEN";
}

/** Giờ máy chủ ước tính ngay lúc gọi. */
function serverNow(offsetMs: number): number {
  return Date.now() + offsetMs;
}

/** Đồng hồ máy khách cập nhật định kỳ; 0 cho tới khi chạy trên trình duyệt. */
export function useNowMs(intervalMs = 30_000): number {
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

export function useSavedChannel(
  id: string,
  { isActive = true }: { readonly isActive?: boolean } = {},
) {
  const cached = typeof window === "undefined" ? undefined : snapshots.get(id);
  const [channels, setChannels] = useState<SavedChannelItem[] | undefined>(
    cached ? [...cached.channels] : undefined,
  );
  const [error, setError] = useState("");
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [consentBusy, setConsentBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useState<SavedMessage[]>(() => [...(cached?.messages ?? [])]);
  const [nextCursor, setNextCursor] = useState<string | null | undefined>(cached?.nextCursor);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const [offsetMs, setOffsetMs] = useState(0);
  const [isPastExpiry, setIsPastExpiry] = useState(false);
  const clientNowMs = useNowMs();
  const nowMs = clientNowMs > 0 ? clientNowMs + offsetMs : 0;

  const outgoingRef = useRef({ text: "", clientMsgId: "" });
  const channel = channels?.find((c) => c.savedConnectionId === id);
  const channelStatus =
    channel && isPastExpiry ? "EXPIRED" : channel && savedStatusAt(channel, nowMs);
  const selected =
    channel && channelStatus && channelStatus !== channel.status
      ? { ...channel, status: channelStatus }
      : channel;
  const path = `${SAVED_CONNECTIONS_URL}/${id}`;

  useEffect(() => {
    if (!channels || blocked) return;
    snapshots.set(id, { channels, messages, nextCursor });
  }, [blocked, channels, id, messages, nextCursor]);

  // Khóa gửi đúng lúc kênh hết hạn theo giờ máy chủ, không đợi nhịp đồng hồ 30 giây.
  const openUntil = channel?.status === "OPEN" ? channel.expiresAt : null;
  useEffect(() => {
    if (openUntil === null) return undefined;
    const remainingMs = Date.parse(openUntil) - serverNow(offsetMs);
    const timer = window.setTimeout(() => setIsPastExpiry(true), Math.max(0, remainingMs));
    return () => {
      window.clearTimeout(timer);
      setIsPastExpiry(false);
    };
  }, [offsetMs, openUntil]);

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
        `${SAVED_CONNECTIONS_URL}?savedConnectionId=${encodeURIComponent(id)}`,
      );
      if (!alive) return;
      if (!result.ok) {
        setError(result.problem.message);
        setErrorCode(result.problem.code ?? null);
        return;
      }
      const serverMs = Date.parse(result.serverDate ?? "");
      if (Number.isFinite(serverMs)) {
        const measured = serverMs - Date.now();
        // Đầu mục Date chỉ chính xác tới giây; lệch nhỏ hơn thì giữ mốc cũ để đồng hồ không nhảy.
        setOffsetMs((old) => (Math.abs(measured - old) > 2000 ? measured : old));
      }
      setError("");
      setErrorCode(null);
      setChannels(result.data);
      const current = result.data.find((c) => c.savedConnectionId === id);
      if (current) {
        const r = await api<CursorResponse>(`${path}/messages`);
        if (!alive) return;
        if (r.ok) {
          // API-54 sắp theo UUIDv7 giảm dần. Trang đầu thay thế toàn bộ đoạn vừa đọc.
          const boundary = r.data.nextCursor;
          setMessages((prev) =>
            mergeSavedMessages(
              boundary ? prev.filter((m) => m.messageId < boundary) : [],
              r.data.data,
            ),
          );
          setNextCursor((old) => (boundary === null || old === undefined ? boundary : old));
        } else {
          setError(r.problem.message);
          setErrorCode(r.problem.code ?? null);
        }
        if (current.status === "OPEN") {
          timer = setTimeout(() => void load(), 5000);
        }
      } else {
        snapshots.delete(id);
      }
    }

    void load();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [id, path, version]);

  const reload = useCallback(() => {
    setError("");
    setErrorCode(null);
    setVersion((v) => v + 1);
  }, []);

  const markBlocked = useCallback(() => {
    snapshots.delete(id);
    setBlocked(true);
  }, [id]);

  const loadOlder = useCallback(async () => {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    const r = await api<CursorResponse>(
      `${path}/messages?before=${encodeURIComponent(nextCursor)}`,
    );
    setLoadingOlder(false);
    if (!r.ok) {
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      return;
    }
    setMessages((prev) => mergeSavedMessages(prev, r.data.data));
    setNextCursor(r.data.nextCursor);
  }, [loadingOlder, nextCursor, path]);

  async function sendMessage() {
    const trimmed = text.trim();
    if (!trimmed || sending || codePointLength(trimmed) > CHAT_MESSAGE_MAX_LENGTH) return;
    if (!channel || savedStatusAt(channel, serverNow(offsetMs)) !== "OPEN") {
      setIsPastExpiry(true);
      return;
    }
    if (outgoingRef.current.text !== trimmed) {
      outgoingRef.current = { text: trimmed, clientMsgId: crypto.randomUUID() };
    }
    setSending(true);
    setError("");
    setErrorCode(null);
    const r = await api<{ messageId: string }>(`${path}/messages`, {
      method: "POST",
      body: outgoingRef.current,
    });
    setSending(false);
    if (!r.ok) {
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      return;
    }
    setText("");
    outgoingRef.current = { text: "", clientMsgId: "" };
    setVersion((v) => v + 1);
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
    if (text.trim() !== "") {
      await sendMessage();
    } else {
      setVersion((v) => v + 1);
    }
    return true;
  }

  async function close(): Promise<boolean> {
    if (actionBusy) return false;
    setActionBusy(true);
    const r = await api(`${path}/close`, { method: "POST" });
    setActionBusy(false);
    if (!r.ok) {
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      return false;
    }
    setNotice("Đã đóng kênh. Hai bạn vẫn xem lại được lịch sử trò chuyện.");
    setVersion((v) => v + 1);
    return true;
  }

  async function block(): Promise<boolean> {
    if (!selected || actionBusy) return false;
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
    if (!r.ok) {
      setError(r.problem.message);
      setErrorCode(r.problem.code ?? null);
      return false;
    }
    snapshots.delete(id);
    setBlocked(true);
    return true;
  }

  /** Gửi báo cáo một tin; trả thông báo lỗi hoặc `null` khi thành công. */
  async function report(
    target: ChatMessageView,
    reason: string,
    note: string,
  ): Promise<string | null> {
    const r = await api("/api/v1/reports", {
      method: "POST",
      body: {
        targetType: "SAVED_CONNECTION_MESSAGE",
        targetId: target.id,
        reason,
        ...(note ? { note } : {}),
      },
    });
    if (!r.ok) return r.problem.message;
    setNotice(`Đã gửi báo cáo tin của ${target.author}. Bộ phận kiểm duyệt sẽ xem xét.`);
    return null;
  }

  const isOpen = selected?.status === "OPEN" && !blocked;
  const snapshot =
    selected?.status === "OPEN"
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

  useMarkChannelRead(selected ? path : null, messages.at(-1)?.messageId, isActive);

  return {
    channels,
    selected,
    error,
    errorCode,
    needsChatHistoryConsent: isChatHistoryConsentError(errorCode),
    consentBusy,
    acceptChatHistoryConsent,
    notice,
    setNotice,
    text,
    setText,
    sending,
    actionBusy,
    blocked,
    nextCursor,
    loadingOlder,
    isOpen,
    snapshot,
    chatMessages,
    latestPeerMessage,
    reload,
    markBlocked,
    loadOlder,
    sendMessage,
    close,
    block,
    report,
  };
}

export type SavedChannelState = ReturnType<typeof useSavedChannel>;
