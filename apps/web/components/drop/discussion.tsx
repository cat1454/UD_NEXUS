"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { DropRoomDetail } from "@ud-nexus/core";

import { ConfirmDialog, Dialog, ErrorAlert, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { requestPortalJson } from "@/lib/portal/api-client";
import { realtimeOrigin } from "@/lib/portal/realtime-origin";

import {
  computeServerOffsetMs,
  formatMmSs,
  formatTimerSpoken,
  milestoneAnnouncementFor,
  secondsRemaining,
} from "./clock";
import {
  DROP_MESSAGE_MAX_CODE_POINTS,
  DROP_REPORT_REASONS,
  formatChatTimeGmt7,
  isTerminalRoomError,
  mergeDropMessage,
  roomRoleCopy,
  roomStatusHeading,
  togglePinnedId,
  type DropMessageItem,
} from "./discussion-model";

export interface DiscussionProps {
  readonly roomId: string;
  readonly initialRoom?: DropRoomDetail;
  /** Khi tích hợp SC-14 & SC-15 trên cùng URL /drop/rooms/[roomId], gọi hàm này để chuyển pha không cần redirect. */
  readonly onNonDiscussing?: (room: DropRoomDetail) => void;
}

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

export function Discussion({ roomId, initialRoom, onNonDiscussing }: DiscussionProps) {
  const socketRef = useRef<Socket | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const outgoingRef = useRef({ text: "", clientMsgId: "" });
  const phaseEndsAtMsRef = useRef(initialRoom ? Date.parse(initialRoom.phaseEndsAt) : 0);
  const serverOffsetMsRef = useRef(0);
  const followLatest = useRef(true);
  const onNonDiscussingRef = useRef(onNonDiscussing);

  const [room, setRoom] = useState<DropRoomDetail | undefined>(initialRoom);
  const [connected, setConnected] = useState(false);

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

  // Hộp thoại Báo cáo tin nhắn (API-69) & Chặn bí danh (API-70) — phối hợp #108.
  const [reportTarget, setReportTarget] = useState<DropMessageItem | null>(null);
  const [reportReason, setReportReason] = useState<string>("HARASSMENT");
  const [reportNote, setReportNote] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState("");

  const [blockAlias, setBlockAlias] = useState<string | null>(null);
  const [blockBusy, setBlockBusy] = useState(false);

  useEffect(() => {
    onNonDiscussingRef.current = onNonDiscussing;
  }, [onNonDiscussing]);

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
          setError(socketErrorMessage(reply, "Không vào được phòng. Hãy thử kết nối lại."));
          return;
        }

        setConnected(true);
        setError("");
        if (isRoomDetailPayload(reply)) {
          handleRoomSnapshot(reply);
        }
        void readRoom();
      } catch {
        if (alive) setError("Không vào được phòng. Hãy kiểm tra mạng và thử kết nối lại.");
      }
    });

    socket.on("disconnect", () => {
      setConnected(false);
    });

    socket.on("connect_error", () => {
      setConnected(false);

      setError("Mất kết nối. Phòng được bảo lưu tối đa 60 giây.");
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

  useEffect(() => {
    // Chỉ cuộn lịch sử, tránh kéo cả trang xuống dưới thanh điều hướng di động.
    const log = logRef.current;
    if (log && followLatest.current && !log.contains(document.activeElement))
      log.scrollTop = log.scrollHeight;
  }, [room?.messages.length]);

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

  async function submitReport() {
    if (!reportTarget || reportBusy) return;
    setReportBusy(true);
    setReportError("");
    const result = await requestPortalJson<{ id: string }>("/api/v1/reports", {
      method: "POST",
      body: {
        targetType: "DROP_MESSAGE",
        targetId: reportTarget.messageId,
        reason: reportReason,
        ...(reportNote.trim() ? { note: reportNote.trim() } : {}),
      },
    });
    setReportBusy(false);
    if (!result.ok) {
      setReportError(result.problem.message);
      return;
    }
    setReportTarget(null);
    setReportNote("");
    setNotice("Đã gửi báo cáo vi phạm cho bộ phận kiểm duyệt.");
  }

  async function confirmBlock() {
    if (!blockAlias || blockBusy) return;
    setBlockBusy(true);
    const result = await requestPortalJson<{ blockId: string }>("/api/v1/alias-blocks", {
      method: "POST",
      body: { contextType: "DROP_ROOM", contextId: roomId, alias: blockAlias },
    });
    setBlockBusy(false);
    setBlockAlias(null);
    if (!result.ok) {
      setError(result.problem.message);
      return;
    }
    setNotice(`Đã chặn bí danh ${blockAlias}. Hai bên sẽ không được ghép lại ở các phiên sau.`);
  }

  if (terminalError) {
    return (
      <section className="mx-auto max-w-2xl space-y-4 px-4 py-8">
        <ErrorAlert
          title="Không thể truy cập phòng"
          message={terminalError}
          hint="Bạn có thể quay lại trang Phiên ghép đội để xem trạng thái đăng ký hoặc tham gia phiên kế tiếp."
        />
        <Link href={{ pathname: "/drop" }} className={actionStyles("primary", "sm")}>
          Quay lại Phiên ghép đội
        </Link>
      </section>
    );
  }

  const draftLength = Array.from(draft).length;
  const roleCopy = room ? roomRoleCopy(room.kind, room.me.side) : null;
  const pinnedMessages = room
    ? room.messages.filter((m) => room.pinnedMessageIds.includes(m.messageId))
    : [];
  const introText = room?.teamIntro ?? room?.candidateStatement ?? null;
  const isDiscussing = room?.status === "DISCUSSING";

  return (
    <section className="mx-auto max-w-5xl space-y-4 px-4 py-4 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-text sm:text-2xl">
              {room ? roomStatusHeading(room.status) : "Phòng thảo luận 8 phút"}
            </h1>
            {roleCopy && (
              <StatusBadge status={room?.status ?? "DISCUSSING"} label={roleCopy.badge} />
            )}
          </div>
          {roleCopy && <p className="text-sm text-muted">{roleCopy.peerLabel}</p>}
        </div>

        <span
          role="timer"
          tabIndex={0}
          aria-label={formatTimerSpoken(left)}
          className={`rounded-md border px-4 py-2 font-mono text-xl font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
            left <= 60
              ? "border-danger bg-danger-subtle text-danger"
              : "border-border bg-surface-sunken text-text"
          }`}
        >
          <span className="sr-only">{formatTimerSpoken(left)}</span>
          <span aria-hidden="true">{formatMmSs(left)}</span>
        </span>
      </header>

      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>

      <p role="status" className="text-sm text-muted">
        {!isDiscussing && room
          ? "Phiên thảo luận đã kết thúc."
          : connected
            ? "Đã kết nối thời gian thực"
            : "Mất kết nối, đang kết nối lại… Giữ chỗ tối đa 60 giây"}
      </p>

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
          onRetry={
            isDiscussing && !connected
              ? () => {
                  setConnected(false);
                  setAttempt((v) => v + 1);
                }
              : undefined
          }
          retryLabel="Kết nối lại"
          blocking={false}
        />
      )}

      {!room && !error && (
        <p role="status" className="text-sm text-muted">
          Đang tải phòng thảo luận…
        </p>
      )}

      {room && !isDiscussing && !onNonDiscussing && (
        <article className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <h2 className="text-lg font-semibold text-text">{roomStatusHeading(room.status)}</h2>
          <p className="text-sm text-muted">
            {room.status === "CHOOSING"
              ? "Phòng đã chuyển sang bước lựa chọn cuối phiên (1,5 phút)."
              : "Phòng thảo luận không còn mở."}
          </p>
          {pinnedMessages.length > 0 && (
            <div className="space-y-2 rounded-lg bg-surface-sunken p-3">
              <h3 className="text-sm font-semibold text-text">
                Ý đã ghim ({pinnedMessages.length})
              </h3>
              <ul className="space-y-1 text-sm text-text">
                {pinnedMessages.map((m) => (
                  <li key={m.messageId}>
                    <strong>{m.kind === "USER" ? m.alias : "Hệ thống"}:</strong> {m.text}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Link href={{ pathname: "/drop" }} className={actionStyles("secondary", "sm")}>
            Quay lại Phiên ghép đội
          </Link>
        </article>
      )}

      {room && isDiscussing && (
        <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <aside className="space-y-4">
            <div className="space-y-2 rounded-xl border border-border bg-surface p-4 text-sm">
              <p className="text-text">
                Bạn là <strong>{room.me.alias}</strong>
              </p>
              <div className="space-y-1">
                <p className="font-medium text-muted">Thành viên trong phòng:</p>
                <ul className="space-y-1">
                  {room.participants.map((p) => (
                    <li
                      key={p.alias}
                      className="flex flex-wrap items-center justify-between gap-2 text-text"
                    >
                      <span>
                        {p.alias}
                        {p.alias === room.me.alias ? " (bạn)" : ""}
                        {!p.online ? " · ngoại tuyến" : ""}
                      </span>
                      {p.alias !== room.me.alias && (
                        <button
                          type="button"
                          className="text-xs font-medium text-danger underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                          onClick={() => setBlockAlias(p.alias)}
                        >
                          Chặn bí danh
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {introText && roleCopy && (
              <div className="space-y-1 rounded-xl border border-border bg-surface p-4">
                <h2 className="text-sm font-semibold text-text">{roleCopy.introHeading}</h2>
                <blockquote className="border-l-4 border-accent pl-3 text-sm text-text">
                  {introText}
                </blockquote>
              </div>
            )}

            <div className="space-y-2 rounded-xl border border-border bg-surface p-4">
              <h2 className="text-sm font-semibold text-text">
                Ý đã ghim ({pinnedMessages.length})
              </h2>
              {pinnedMessages.length === 0 ? (
                <p className="text-xs text-muted">
                  Chưa có ý nào được ghim. Bấm &ldquo;Ghim ý&rdquo; ở bất kỳ tin nhắn nào để lưu vào
                  Thẻ tổng kết.
                </p>
              ) : (
                <ul className="space-y-2 text-xs text-text">
                  {pinnedMessages.map((m) => (
                    <li key={m.messageId} className="rounded-md bg-surface-sunken p-2">
                      <strong>{m.alias}:</strong> {m.text}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>

          <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface p-4">
            <div
              ref={logRef}
              onScroll={(event) => {
                const log = event.currentTarget;
                followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 48;
              }}
              role="log"
              aria-label="Luồng tin nhắn phòng thảo luận"
              aria-relevant="additions text"
              tabIndex={0}
              className="max-h-[55vh] min-h-[16rem] space-y-3 overflow-y-auto rounded-lg border border-border bg-surface-sunken/40 p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              {room.messages.length === 0 && (
                <p className="text-sm text-muted">
                  Hãy bắt đầu trao đổi! Sau 90 giây im lặng, Hệ thống sẽ gửi một câu hỏi gợi mở.
                </p>
              )}
              {room.messages.map((m) => {
                const isMine = m.kind === "USER" && m.alias === room.me.alias;
                const isSystem = m.kind !== "USER";
                const pinned = room.pinnedMessageIds.includes(m.messageId);
                return (
                  <article
                    key={m.messageId}
                    className={
                      isSystem
                        ? "rounded-lg border border-info/40 bg-info-subtle p-3 text-sm text-text"
                        : isMine
                          ? "ml-auto w-fit max-w-[90%] rounded-lg border border-border bg-surface-sunken p-3 text-sm text-text"
                          : "w-fit max-w-[90%] rounded-lg border border-border bg-surface p-3 text-sm text-text"
                    }
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      <strong className="text-text">{isSystem ? "Hệ thống" : m.alias}</strong>
                      <span>{formatChatTimeGmt7(m.createdAt)}</span>
                      {pinned && (
                        <span className="rounded bg-warning-subtle px-1.5 py-0.5 font-medium text-warning">
                          Đã ghim
                        </span>
                      )}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words text-text">{m.text}</p>
                    {m.kind === "USER" && (
                      <div className="mt-2 flex flex-wrap gap-3">
                        <button
                          type="button"
                          className="min-h-11 min-w-11 px-1 text-xs font-medium text-accent underline disabled:opacity-50"
                          disabled={pending || !connected || left === 0}
                          aria-pressed={pinned}
                          onClick={() =>
                            void emitAction("pin_message", {
                              messageId: m.messageId,
                              pinned: !pinned,
                            })
                          }
                        >
                          {pinned ? "Bỏ ghim" : "Ghim ý"}
                        </button>
                        {!isMine && (
                          <button
                            type="button"
                            className="min-h-11 min-w-11 px-1 text-xs font-medium text-danger underline"
                            onClick={() => {
                              setReportError("");
                              setReportTarget(m);
                            }}
                          >
                            Báo cáo
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void submitMessage();
              }}
            >
              <div className="flex gap-2">
                <input
                  aria-label="Tin nhắn phòng thảo luận"
                  className="min-w-0 flex-1 rounded-md border border-border bg-surface p-3 text-base text-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-focus-ring/40"
                  value={draft}
                  readOnly={pending}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Chia sẻ ý tưởng… (không gửi SĐT, email hoặc liên kết cá nhân)"
                />
                <button
                  type="submit"
                  className={actionStyles("primary")}
                  disabled={
                    !connected ||
                    left === 0 ||
                    pending ||
                    draft.trim() === "" ||
                    draftLength > DROP_MESSAGE_MAX_CODE_POINTS
                  }
                >
                  Gửi
                </button>
              </div>
              <p className="text-xs text-muted">
                {draftLength}/{DROP_MESSAGE_MAX_CODE_POINTS} ký tự · Nhấn Enter để gửi.
              </p>
            </form>
          </div>
        </div>
      )}

      <Dialog
        open={reportTarget !== null}
        onClose={() => {
          if (!reportBusy) setReportTarget(null);
        }}
        title="Báo cáo tin nhắn vi phạm"
        description={
          reportTarget
            ? `Báo cáo tin nhắn của ${reportTarget.alias}. Nội dung vi phạm sẽ được gửi cho bộ phận kiểm duyệt.`
            : undefined
        }
        closeDisabled={reportBusy}
        footer={
          <>
            <button
              type="button"
              className={actionStyles("secondary", "sm")}
              disabled={reportBusy}
              onClick={() => setReportTarget(null)}
            >
              Hủy
            </button>
            <button
              type="button"
              className={actionStyles("primary", "sm")}
              disabled={reportBusy}
              onClick={() => void submitReport()}
            >
              {reportBusy ? "Đang gửi…" : "Gửi báo cáo"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {reportError && <ErrorAlert message={reportError} />}
          <label className="block text-sm font-medium text-text">
            Lý do báo cáo
            <select
              className="mt-1 block w-full rounded-md border border-border bg-surface p-2 text-sm text-text"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
            >
              {DROP_REPORT_REASONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-text">
            Ghi chú thêm (tùy chọn)
            <textarea
              rows={3}
              className="mt-1 block w-full rounded-md border border-border bg-surface p-2 text-sm text-text"
              value={reportNote}
              onChange={(e) => setReportNote(e.target.value)}
              placeholder="Mô tả ngắn vấn đề bạn gặp phải…"
            />
          </label>
        </div>
      </Dialog>

      <ConfirmDialog
        open={blockAlias !== null}
        onClose={() => {
          if (!blockBusy) setBlockAlias(null);
        }}
        onConfirm={() => void confirmBlock()}
        title={blockAlias ? `Chặn bí danh ${blockAlias}?` : "Chặn bí danh?"}
        description="Hệ thống sẽ không ghép bạn với người này ở các Phiên ghép đội và kênh Bảng tin sau."
        confirmLabel="Chặn bí danh này"
        cancelLabel="Hủy"
        irreversible
        loading={blockBusy}
      />
    </section>
  );
}
