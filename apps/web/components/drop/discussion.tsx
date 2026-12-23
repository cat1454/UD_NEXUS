"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { io, type Socket } from "socket.io-client";
import type { DropRoomDetail } from "@ud-nexus/core";

import { AliasBlockConfirmDialog, ReportDialog } from "@/components/moderation";
import { Button, ErrorAlert, LoadingSkeleton, NotFoundState } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import { requestPortalJson } from "@/lib/portal/api-client";
import { realtimeOrigin } from "@/lib/portal/realtime-origin";

import { ActionMenu } from "./chat/action-menu";
import { AliasAvatar } from "./chat/channel-parts";
import { ChatComposer } from "./chat/chat-composer";
import { ChatLog } from "./chat/chat-log";
import { formatChatClock, type ChatMessageView } from "./chat/chat-model";
import {
  computeServerOffsetMs,
  formatTimerSpoken,
  milestoneAnnouncementFor,
  secondsRemaining,
} from "./clock";
import {
  DROP_MESSAGE_MAX_CODE_POINTS,
  isTerminalRoomError,
  mergeDropMessage,
  roomKindLabel,
  roomRoleCopy,
  roomStatusHeading,
  togglePinnedId,
  type DropMessageItem,
} from "./discussion-model";
import { DROP_DISCUSSION_SECONDS, PhaseTimerBar, PhaseTimerChip } from "./phase-timer";

export interface DiscussionProps {
  readonly roomId: string;
  readonly initialRoom?: DropRoomDetail;
  /** Khi tích hợp SC-14 & SC-15 trên cùng URL /drop/rooms/[roomId], gọi hàm này để chuyển pha không cần redirect. */
  readonly onNonDiscussing?: (room: DropRoomDetail) => void;
}

/** Mã từ chối bắt tay của Realtime, trùng `HANDSHAKE_ERROR.tooManyConnections`. */
const TOO_MANY_CONNECTIONS = "TOO_MANY_CONNECTIONS";

type RealtimeState = "connecting" | "online" | "offline";
type MobilePanel = "chat" | "pinned" | "room";

function isRoomDetailPayload(value: unknown): value is DropRoomDetail {
  return (
    typeof value === "object" &&
    value !== null &&
    !("errorCode" in value) &&
    "roomId" in value &&
    "messages" in value &&
    "phaseEndsAt" in value &&
    "serverTime" in value
  );
}

function socketErrorMessage(result: unknown, fallback: string): string {
  if (
    typeof result === "object" &&
    result !== null &&
    "message" in result &&
    typeof result.message === "string" &&
    result.message.trim() !== ""
  ) {
    return result.message;
  }
  return fallback;
}

function toChatMessage(
  message: DropMessageItem,
  myAlias: string,
  pinnedIds: readonly string[],
): ChatMessageView {
  const isUser = message.kind === "USER";
  return {
    id: message.messageId,
    text: message.text,
    author: isUser ? message.alias : "Hệ thống",
    isMine: isUser && message.alias === myAlias,
    isSystem: !isUser,
    createdAt: message.createdAt,
    pinned: pinnedIds.includes(message.messageId),
  };
}

export function Discussion({ roomId, initialRoom, onNonDiscussing }: DiscussionProps) {
  const socketRef = useRef<Socket | null>(null);
  const outgoingRef = useRef({ text: "", clientMsgId: "" });
  const phaseEndsAtMsRef = useRef(initialRoom ? Date.parse(initialRoom.phaseEndsAt) : 0);
  const serverOffsetMsRef = useRef(0);
  const onNonDiscussingRef = useRef(onNonDiscussing);
  const tabRefs = useRef<Record<MobilePanel, HTMLButtonElement | null>>({
    chat: null,
    pinned: null,
    room: null,
  });

  const [room, setRoom] = useState<DropRoomDetail | undefined>(initialRoom);
  const [realtime, setRealtime] = useState<RealtimeState>("connecting");

  const [terminalError, setTerminalError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [left, setLeft] = useState(() =>
    initialRoom
      ? Math.max(
          0,
          Math.ceil(
            (Date.parse(initialRoom.phaseEndsAt) - Date.parse(initialRoom.serverTime)) / 1000,
          ),
        )
      : 0,
  );
  const [announcement, setAnnouncement] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [panel, setPanel] = useState<MobilePanel>("chat");

  // Báo cáo tin nhắn (API-69) và chặn bí danh (API-70).
  const [reportTarget, setReportTarget] = useState<ChatMessageView | null>(null);
  const [blockAlias, setBlockAlias] = useState<string | null>(null);
  const [blockedAliases, setBlockedAliases] = useState<readonly string[]>([]);

  useEffect(() => {
    onNonDiscussingRef.current = onNonDiscussing;
  }, [onNonDiscussing]);

  // Thông báo nhẹ tự ẩn sau 8 giây để không chồng lên khung chat.
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const applyClock = useCallback((phaseEndsAt: string, serverTime: string) => {
    const nowMs = Date.now();
    const endsMs = Date.parse(phaseEndsAt);
    if (Number.isNaN(endsMs)) return;
    phaseEndsAtMsRef.current = endsMs;
    serverOffsetMsRef.current = computeServerOffsetMs(serverTime, nowMs);
    const remaining = secondsRemaining(endsMs, serverOffsetMsRef.current, nowMs);
    setLeft(remaining);
    const milestone = milestoneAnnouncementFor(remaining);
    if (milestone) setAnnouncement(milestone);
  }, []);

  useEffect(() => {
    let alive = true;
    let sequence = 0;
    let pendingUpdates: ((snapshot: DropRoomDetail) => DropRoomDetail)[] | undefined;
    function updateRoom(update: (snapshot: DropRoomDetail) => DropRoomDetail) {
      pendingUpdates?.push(update);
      setRoom((prev) => (prev ? update(prev) : prev));
    }
    let checking = false;
    let stopped = false;

    const socket = io(`${realtimeOrigin()}/drop`, {
      transports: ["websocket"],
      withCredentials: true,
    });
    socketRef.current = socket;

    function handleRoomSnapshot(detail: DropRoomDetail) {
      applyClock(detail.phaseEndsAt, detail.serverTime);
      setRoom(detail);
      if (detail.status !== "DISCUSSING") {
        stopped = true;
        socket.disconnect();
        onNonDiscussingRef.current?.(detail);
      }
    }

    async function readRoom() {
      const requestSeq = ++sequence;
      pendingUpdates = [];
      const result = await requestPortalJson<DropRoomDetail>(`/api/v1/drop-rooms/${roomId}`);
      if (!alive || stopped || requestSeq !== sequence) return;
      const updates = pendingUpdates;
      pendingUpdates = undefined;
      if (!result.ok) {
        if (isTerminalRoomError(result.status)) {
          stopped = true;
          setTerminalError(result.problem.message);
          setRoom(undefined);
          socket.disconnect();
          return;
        }
        setError(result.problem.message);
        return;
      }
      setError("");
      setTerminalError("");
      handleRoomSnapshot(updates.reduce((detail, update) => update(detail), result.data));
    }

    socket.on("connect", async () => {
      if (stopped) {
        socket.disconnect();
        return;
      }
      try {
        const reply: unknown = await socket.timeout(6000).emitWithAck("join_room", { roomId });
        if (!alive || !socket.connected) return;
        if (reply && typeof reply === "object" && "errorCode" in reply) {
          const code = "errorCode" in reply ? String(reply.errorCode) : "";
          if (code === "NOT_FOUND" || code === "UNAUTHENTICATED" || code === "FORBIDDEN") {
            stopped = true;
            setTerminalError(socketErrorMessage(reply, "Bạn không còn ở trong phòng này."));
            socket.disconnect();
            return;
          }
          setRealtime("offline");
          setError(socketErrorMessage(reply, "Không vào được phòng. Hãy thử kết nối lại."));
          return;
        }

        setRealtime("online");
        setError("");
        if (isRoomDetailPayload(reply)) {
          handleRoomSnapshot(reply);
        }
        void readRoom();
      } catch {
        if (alive) setRealtime("offline");
      }
    });

    socket.on("disconnect", () => {
      if (alive && !stopped) setRealtime("offline");
    });

    // Một thông báo mất kết nối duy nhất do dải trạng thái hiển thị; không đẩy thêm lỗi trùng.
    socket.on("connect_error", (failure) => {
      if (!alive || stopped) return;
      setRealtime("offline");
      // Máy chủ từ chối thì Socket.IO không tự thử lại; người dùng phải đóng bớt tab trước.
      if (failure.message === TOO_MANY_CONNECTIONS) {
        setError("Bạn đang mở quá nhiều tab. Đóng bớt tab rồi bấm Kết nối lại.");
      }
    });

    socket.on("server_time", (payload: { phaseEndsAt: string; serverTime: string }) => {
      const deadline = phaseEndsAtMsRef.current;
      if (
        deadline &&
        (Date.parse(payload.phaseEndsAt) !== deadline || Date.parse(payload.serverTime) >= deadline)
      ) {
        if (!checking && !stopped) {
          checking = true;
          void readRoom().finally(() => {
            checking = false;
          });
        }
        return;
      }
      applyClock(payload.phaseEndsAt, payload.serverTime);
    });

    socket.on("room_state", () => {
      void readRoom();
    });

    socket.on("message_created", (message: DropMessageItem) => {
      if (!message?.messageId) {
        void readRoom();
        return;
      }
      updateRoom((prev) => ({ ...prev, messages: mergeDropMessage(prev.messages, message) }));
    });

    socket.on("message_pinned", (payload: { messageId: string; pinned: boolean }) => {
      if (!payload?.messageId) return;
      updateRoom((prev) => ({
        ...prev,
        pinnedMessageIds: togglePinnedId(prev.pinnedMessageIds, payload.messageId, payload.pinned),
      }));
    });

    socket.on("system_prompt", () => {
      setNotice("Hệ thống vừa gửi một câu hỏi gợi mở để hai bên tiếp tục trao đổi.");
      void readRoom();
    });

    socket.on("participant_left", (payload: { alias?: string }) => {
      setNotice(
        `${payload?.alias ?? "Một thành viên"} tạm mất kết nối. Phòng giữ chỗ tối đa 60 giây.`,
      );
      void readRoom();
    });

    socket.on("participant_rejoined", (payload: { alias?: string }) => {
      setNotice(`${payload?.alias ?? "Thành viên"} đã quay lại phòng.`);
      void readRoom();
    });

    socket.on("room_ended_early", () => {
      setNotice("Người quyết định bên kia đã rời phòng quá 60 giây. Phòng kết thúc sớm.");
      void readRoom();
    });

    socket.on("room_outcome", () => {
      void readRoom();
    });

    void readRoom();

    const timer = window.setInterval(() => {
      if (!phaseEndsAtMsRef.current) return;
      const remaining = secondsRemaining(
        phaseEndsAtMsRef.current,
        serverOffsetMsRef.current,
        Date.now(),
      );
      setLeft(remaining);
      const milestone = milestoneAnnouncementFor(remaining);
      if (milestone) setAnnouncement(milestone);
      if (remaining === 0 && !checking && !stopped) {
        checking = true;
        void readRoom().finally(() => {
          checking = false;
        });
      }
    }, 1000);

    function handleVisibility() {
      if (document.visibilityState !== "visible") return;
      if (phaseEndsAtMsRef.current) {
        const remaining = secondsRemaining(
          phaseEndsAtMsRef.current,
          serverOffsetMsRef.current,
          Date.now(),
        );
        setLeft(remaining);
      }
      if (socket.connected && !stopped) {
        socket.emit("sync_time", { roomId });
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibility);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [applyClock, attempt, roomId]);

  async function emitAction(event: string, payload: object): Promise<boolean> {
    if (!socketRef.current?.connected || pending) return false;
    setPending(true);
    try {
      const reply: unknown = await socketRef.current
        .timeout(6500)
        .emitWithAck(event, { roomId, ...payload });
      if (reply && typeof reply === "object" && "errorCode" in reply) {
        setError(
          reply.errorCode === "RATE_LIMITED"
            ? "Thao tác quá nhanh. Hãy đợi một chút rồi thử lại."
            : socketErrorMessage(reply, "Không thể thực hiện yêu cầu."),
        );
        return false;
      }
      setError("");
      return true;
    } catch {
      setError("Chưa nhận được xác nhận từ máy chủ. Bản nháp vẫn được giữ; hãy thử lại.");
      return false;
    } finally {
      setPending(false);
    }
  }

  async function submitMessage() {
    const text = draft.trim();
    if (!text || Array.from(text).length > DROP_MESSAGE_MAX_CODE_POINTS) return;
    if (outgoingRef.current.text !== text) {
      outgoingRef.current = { text, clientMsgId: crypto.randomUUID() };
    }
    const ok = await emitAction("send_message", outgoingRef.current);
    if (ok) {
      setDraft("");
      outgoingRef.current = { text: "", clientMsgId: "" };
    }
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const order: MobilePanel[] = ["chat", "pinned", "room"];
    const index = order.indexOf(panel);
    let next: MobilePanel | undefined;
    if (event.key === "ArrowRight") next = order[(index + 1) % order.length];
    else if (event.key === "ArrowLeft") next = order[(index - 1 + order.length) % order.length];
    else if (event.key === "Home") next = order[0];
    else if (event.key === "End") next = order[order.length - 1];
    if (!next) return;
    event.preventDefault();
    setPanel(next);
    tabRefs.current[next]?.focus();
  }

  if (terminalError) {
    return (
      <NotFoundState
        headingLevel={1}
        title="Không vào được phòng này"
        description={`${terminalError} Bạn có thể xem trạng thái đăng ký hoặc tham gia phiên kế tiếp.`}
        backHref="/drop"
        backLabel="Về Phiên ghép đội"
        className="mx-auto max-w-2xl"
      />
    );
  }

  const roleCopy = room ? roomRoleCopy(room.kind, room.me.side) : null;
  const pinnedMessages = room
    ? room.messages.filter((m) => room.pinnedMessageIds.includes(m.messageId))
    : [];
  const introText = room?.teamIntro ?? room?.candidateStatement ?? null;
  const isDiscussing = room?.status === "DISCUSSING";
  const online = realtime === "online";
  const timeUp = left === 0;
  const chatMessages = room
    ? room.messages.map((m) => toChatMessage(m, room.me.alias, room.pinnedMessageIds))
    : [];
  const spokenTimer = formatTimerSpoken(left);

  const tabs: readonly { readonly key: MobilePanel; readonly label: string }[] = [
    { key: "chat", label: "Trò chuyện" },
    { key: "pinned", label: `Ý đã ghim (${pinnedMessages.length})` },
    { key: "room", label: "Trong phòng" },
  ];

  return (
    <div data-connection={realtime} className="mx-auto flex max-w-6xl flex-col gap-4">
      <div className="sticky top-0 z-(--z-sticky) -mx-4 border-b border-border bg-surface-page/95 px-4 pt-2 pb-2 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl text-text sm:text-2xl">Phòng thảo luận</h1>
            {room && roleCopy && (
              <p className="truncate text-sm text-muted">
                <span className="font-medium text-text">{roomKindLabel(room.kind)}</span>
                <span aria-hidden="true"> · </span>
                <span className="max-sm:hidden">{roleCopy.peerLabel}</span>
                <span className="sm:hidden">Bạn là {room.me.alias}</span>
              </p>
            )}
          </div>
          {room && isDiscussing && (
            <PhaseTimerChip
              remainingSeconds={left}
              totalSeconds={DROP_DISCUSSION_SECONDS}
              spokenText={spokenTimer}
            />
          )}
        </div>
        {room && isDiscussing && (
          <PhaseTimerBar
            remainingSeconds={left}
            totalSeconds={DROP_DISCUSSION_SECONDS}
            className="mt-2"
          />
        )}
      </div>

      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>

      {isDiscussing && realtime === "offline" && (
        <div
          role="status"
          className="ui-enter flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-strong bg-warning-subtle px-4 py-3 text-sm text-text"
        >
          <p>
            <strong className="text-warning">Mất kết nối, đang kết nối lại…</strong> Phòng giữ chỗ
            cho bạn tối đa 60 giây.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setRealtime("connecting");
              setAttempt((v) => v + 1);
            }}
          >
            Kết nối lại
          </Button>
        </div>
      )}

      {notice && (
        <p
          role="status"
          className="ui-enter rounded-lg border border-border bg-surface px-4 py-2 text-sm text-text shadow-sm"
        >
          {notice}
        </p>
      )}

      {!room && !error && <LoadingSkeleton variant="lines" count={6} label="Đang tải phòng" />}
      {!room && error && <ErrorAlert message={error} onRetry={() => setAttempt((v) => v + 1)} />}

      {room && !isDiscussing && !onNonDiscussing && (
        <article className="ui-enter flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-sm">
          <h2 className="text-lg text-text">{roomStatusHeading(room.status)}</h2>
          <p className="text-sm text-muted">
            {room.status === "CHOOSING"
              ? "Phòng đã chuyển sang bước lựa chọn cuối phiên (1 phút 30 giây)."
              : "Phòng thảo luận không còn mở."}
          </p>
          {pinnedMessages.length > 0 && <PinnedList messages={pinnedMessages} />}
          <Link href={{ pathname: "/drop" }} className={actionStyles("secondary", "sm")}>
            Về Phiên ghép đội
          </Link>
        </article>
      )}

      {room && isDiscussing && (
        <>
          <div
            role="tablist"
            aria-label="Khu vực trong phòng"
            className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface p-1 lg:hidden"
          >
            {tabs.map((tab) => (
              <button
                key={tab.key}
                ref={(node) => {
                  tabRefs.current[tab.key] = node;
                }}
                id={`phong-tab-${tab.key}`}
                type="button"
                role="tab"
                aria-selected={panel === tab.key}
                aria-controls={`phong-panel-${tab.key}`}
                tabIndex={panel === tab.key ? 0 : -1}
                onKeyDown={handleTabKey}
                onClick={() => setPanel(tab.key)}
                className="min-h-touch rounded-md px-2 text-sm font-medium text-muted transition-colors duration-(--duration-fast) aria-selected:bg-primary aria-selected:text-white"
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <section
              id="phong-panel-chat"
              role="tabpanel"
              aria-labelledby="phong-tab-chat"
              className={cx(
                "flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface p-3 shadow-sm sm:p-4",
                panel !== "chat" && "max-lg:hidden",
              )}
            >
              <ChatLog
                messages={chatMessages}
                label="Tin nhắn trong phòng thảo luận"
                className="h-[clamp(18rem,calc(100dvh-22rem),40rem)] lg:h-[clamp(20rem,calc(100dvh-17rem),40rem)]"
                emptyState={
                  <>
                    <span className="block font-medium text-text">Chào nhau một câu nhé!</span>
                    Im lặng 90 giây, hệ thống sẽ gửi một câu hỏi gợi mở.
                  </>
                }
                renderActions={(message) => {
                  if (message.isSystem) return null;
                  const items = [
                    {
                      key: "pin",
                      label: message.pinned ? "Bỏ ghim" : "Ghim ý",
                      disabled: pending || !online || timeUp,
                      onSelect: () =>
                        void emitAction("pin_message", {
                          messageId: message.id,
                          pinned: !message.pinned,
                        }),
                    },
                    ...(message.isMine
                      ? []
                      : [
                          {
                            key: "report",
                            label: "Báo cáo tin này",
                            tone: "danger" as const,
                            onSelect: () => setReportTarget(message),
                          },
                          {
                            key: "block",
                            label: `Chặn ${message.author}`,
                            tone: "danger" as const,
                            onSelect: () => setBlockAlias(message.author),
                          },
                        ]),
                  ];
                  return (
                    <ActionMenu
                      label={`Thao tác với tin nhắn của ${message.isMine ? "bạn" : message.author} lúc ${formatChatClock(message.createdAt)}`}
                      items={items}
                    />
                  );
                }}
              />

              {error && (
                <ErrorAlert
                  message={error}
                  blocking={false}
                  onRetry={
                    !online
                      ? () => {
                          setRealtime("connecting");
                          setAttempt((v) => v + 1);
                        }
                      : undefined
                  }
                  retryLabel="Kết nối lại"
                />
              )}

              {timeUp ? (
                <p
                  role="status"
                  className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-muted"
                >
                  Hết giờ thảo luận. Đang chuyển sang bước lựa chọn…
                </p>
              ) : (
                <ChatComposer
                  value={draft}
                  onChange={setDraft}
                  onSubmit={() => void submitMessage()}
                  label="Tin nhắn gửi vào phòng"
                  maxLength={DROP_MESSAGE_MAX_CODE_POINTS}
                  pending={pending}
                  blockedReason={
                    online
                      ? undefined
                      : "Đang kết nối. Bạn cứ soạn trước, gửi được ngay khi có mạng."
                  }
                  hint="Enter để gửi, Shift+Enter xuống dòng. Không gửi số điện thoại, email hay liên kết cá nhân."
                />
              )}
            </section>

            <div className="flex min-w-0 flex-col gap-4">
              <section
                id="phong-panel-room"
                role="tabpanel"
                aria-labelledby="phong-tab-room"
                className={cx(
                  "flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 shadow-sm",
                  panel !== "room" && "max-lg:hidden",
                )}
              >
                <h2 className="text-base text-text">Trong phòng</h2>
                <ul className="flex flex-col gap-1">
                  {room.participants.map((p) => {
                    const isMe = p.alias === room.me.alias;
                    const blocked = blockedAliases.includes(p.alias);
                    return (
                      <li key={p.alias} className="flex items-center gap-3">
                        <AliasAvatar name={p.alias} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-text">
                            {p.alias}
                            {isMe ? " (bạn)" : ""}
                          </p>
                          <p className="flex items-center gap-2 text-sm text-muted">
                            <span
                              aria-hidden="true"
                              className={cx(
                                "inline-block size-2 rounded-full",
                                p.online ? "bg-success" : "bg-muted",
                              )}
                            />
                            {blocked ? "Đã chặn" : p.online ? "Đang trong phòng" : "Tạm vắng"}
                          </p>
                        </div>
                        {!isMe && !blocked && (
                          <ActionMenu
                            label={`Thao tác với ${p.alias}`}
                            items={[
                              {
                                key: "block",
                                label: `Chặn ${p.alias}`,
                                tone: "danger",
                                onSelect: () => setBlockAlias(p.alias),
                              },
                            ]}
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
                {introText && roleCopy && (
                  <div className="flex flex-col gap-2 border-t border-border pt-3">
                    <h3 className="text-sm text-text">{roleCopy.introHeading}</h3>
                    <blockquote className="border-l-4 border-primary/40 pl-3 text-sm break-words text-text">
                      {introText}
                    </blockquote>
                  </div>
                )}
              </section>

              <section
                id="phong-panel-pinned"
                role="tabpanel"
                aria-labelledby="phong-tab-pinned"
                className={cx(
                  "flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 shadow-sm",
                  panel !== "pinned" && "max-lg:hidden",
                )}
              >
                <h2 className="text-base text-text">Ý đã ghim ({pinnedMessages.length})</h2>
                {pinnedMessages.length === 0 ? (
                  <p className="text-sm text-muted">
                    Mở nút &ldquo;⋯&rdquo; cạnh một tin rồi chọn Ghim ý. Ý đã ghim sẽ nằm trong Thẻ
                    tổng kết của bạn.
                  </p>
                ) : (
                  <PinnedList messages={pinnedMessages} />
                )}
              </section>
            </div>
          </div>
        </>
      )}

      {reportTarget && (
        <ReportDialog
          key={reportTarget.id}
          open
          onClose={() => setReportTarget(null)}
          targetType="DROP_MESSAGE"
          targetId={reportTarget.id}
          targetLabel={`tin nhắn của ${reportTarget.author}`}
          title="Báo cáo tin nhắn vi phạm"
          initialReason="HARASSMENT"
          closeLabel="Hủy"
          reasonLabel="Lý do báo cáo"
          noteLabel="Ghi chú thêm (tùy chọn)"
          notePlaceholder="Mô tả ngắn vấn đề bạn gặp phải…"
          onSuccess={() => {
            setReportTarget(null);
            setNotice("Đã gửi báo cáo vi phạm cho bộ phận kiểm duyệt.");
          }}
        />
      )}

      <AliasBlockConfirmDialog
        open={blockAlias !== null}
        onClose={() => setBlockAlias(null)}
        contextType="DROP_ROOM"
        contextId={roomId}
        alias={blockAlias ?? ""}
        title={blockAlias ? `Chặn bí danh ${blockAlias}?` : "Chặn bí danh?"}
        description="Hệ thống sẽ không ghép bạn với người này ở các Phiên ghép đội và kênh Bảng tin sau. Phòng hiện tại vẫn tiếp tục tới hết giờ."
        confirmLabel="Chặn bí danh này"
        cancelLabel="Hủy"
        onSuccess={() => {
          const alias = blockAlias;
          if (!alias) return;
          setBlockedAliases((prev) => [...prev, alias]);
          setNotice(`Đã chặn ${alias}. Hai bạn sẽ không được ghép lại ở các phiên sau.`);
        }}
      />
    </div>
  );
}

function PinnedList({ messages }: { readonly messages: readonly DropMessageItem[] }) {
  return (
    <ul className="ui-stagger flex flex-col gap-2">
      {messages.map((m) => (
        <li
          key={m.messageId}
          className="rounded-md border-l-4 border-warning-strong bg-warning-subtle/50 px-3 py-2 text-sm break-words text-text"
        >
          <span className="font-semibold">{m.kind === "USER" ? m.alias : "Hệ thống"}:</span>{" "}
          {m.text}
        </li>
      ))}
    </ul>
  );
}
