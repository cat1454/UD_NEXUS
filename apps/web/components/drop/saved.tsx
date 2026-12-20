"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { ConfirmDialog, Dialog, ErrorAlert, StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import { formatDateTimeGmt7, formatRemainingDuration } from "./decision";

const MAX_MESSAGE_LEN = 1000;
const REPORT_REASONS = [
  { value: "HARASSMENT", label: "Quấy rối hoặc ngôn từ xúc phạm" },
  { value: "PERSONAL_INFO", label: "Cố tình tiết lộ thông tin cá nhân" },
  { value: "SPAM", label: "Tin rác hoặc lặp nội dung" },
  { value: "IDEA_THEFT", label: "Nghi ngờ sao chép ý tưởng" },
  { value: "INAPPROPRIATE", label: "Nội dung không phù hợp" },
  { value: "OTHER", label: "Lý do khác" },
] as const;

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

function channelStatusLabel(status: SavedChannelItem["status"]): string {
  if (status === "OPEN") return "Đang mở";
  if (status === "EXPIRED") return "Đã hết hạn (chỉ đọc)";
  return "Đã đóng (chỉ đọc)";
}

export function SavedChannel({ id }: { readonly id?: string }) {
  const [channels, setChannels] = useState<SavedChannelItem[]>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useState<SavedMessage[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [nowMs, setNowMs] = useState(0);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<SavedMessage | null>(null);
  const [reportReason, setReportReason] = useState<string>("HARASSMENT");
  const [reportNote, setReportNote] = useState("");
  const [reportError, setReportError] = useState("");

  const outgoingRef = useRef({ text: "", clientMsgId: "" });
  const selected = channels?.find((c) => c.savedConnectionId === id);
  const path = id ? `${url}/${id}` : "";

  useEffect(() => {
    const sync = () => setNowMs(Date.now());
    const init = window.setTimeout(sync, 0);
    const timer = window.setInterval(sync, 30_000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      const result = await api<SavedChannelItem[]>(
        id ? `${url}?savedConnectionId=${encodeURIComponent(id)}` : url,
      );
      if (!alive) return;
      if (!result.ok) {
        setError(result.problem.message);
        return;
      }
      setError("");
      setChannels(result.data);
      const current = id ? result.data.find((c) => c.savedConnectionId === id) : undefined;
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
    if (!nextCursor || !id || loadingOlder) return;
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
  }, [id, loadingOlder, nextCursor, path]);

  async function sendMessage() {
    const trimmed = text.trim();
    if (!id || !trimmed || busy || Array.from(trimmed).length > MAX_MESSAGE_LEN) return;
    if (outgoingRef.current.text !== trimmed) {
      outgoingRef.current = { text: trimmed, clientMsgId: crypto.randomUUID() };
    }
    setBusy(true);
    setError("");
    const r = await api<{ messageId: string }>(`${path}/messages`, {
      method: "POST",
      body: outgoingRef.current,
    });
    setBusy(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setText("");
    outgoingRef.current = { text: "", clientMsgId: "" };
    setVersion((v) => v + 1);
  }

  async function confirmClose() {
    if (!id || busy) return;
    setBusy(true);
    const r = await api(`${path}/close`, { method: "POST" });
    setBusy(false);
    setCloseConfirmOpen(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setNotice("Đã đóng kênh kết nối 7 ngày.");
    setVersion((v) => v + 1);
  }

  async function confirmBlock() {
    if (!id || !selected || busy) return;
    setBusy(true);
    const r = await api("/api/v1/alias-blocks", {
      method: "POST",
      body: {
        contextType: "SAVED_CONNECTION",
        contextId: id,
        alias: selected.peerAlias,
      },
    });
    setBusy(false);
    setBlockConfirmOpen(false);
    if (!r.ok) {
      setError(r.problem.message);
      return;
    }
    setNotice(`Đã chặn bí danh ${selected.peerAlias}.`);
  }

  async function submitReport() {
    if (!reportTarget || busy) return;
    setBusy(true);
    setReportError("");
    const r = await api("/api/v1/reports", {
      method: "POST",
      body: {
        targetType: "SAVED_CONNECTION_MESSAGE",
        targetId: reportTarget.messageId,
        reason: reportReason,
        ...(reportNote.trim() ? { note: reportNote.trim() } : {}),
      },
    });
    setBusy(false);
    if (!r.ok) {
      setReportError(r.problem.message);
      return;
    }
    setReportTarget(null);
    setReportNote("");
    setNotice("Đã gửi báo cáo tin nhắn cho bộ phận kiểm duyệt.");
  }

  const draftLength = Array.from(text).length;

  return (
    <section className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-text">Kết nối sau phiên (7 ngày)</h1>
          <p className="text-sm text-muted">
            Kênh trò chuyện ẩn danh giữ liên lạc sau Phiên ghép đội. Hết hạn sau 7 ngày sẽ chuyển
            sang chế độ chỉ đọc.
          </p>
        </div>
        {id && (
          <Link
            href={{ pathname: "/saved-connections" }}
            className={actionStyles("secondary", "sm")}
          >
            Tất cả kênh 7 ngày
          </Link>
        )}
      </header>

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
          onRetry={() => {
            setError("");
            setVersion((v) => v + 1);
          }}
          retryLabel="Tải lại"
        />
      )}

      {!channels && !error && (
        <p role="status" className="text-sm text-muted">
          Đang tải danh sách kênh…
        </p>
      )}

      {!id && channels?.length === 0 && (
        <div className="rounded-xl border border-border bg-surface p-6 text-center">
          <p className="font-medium text-text">Chưa có kênh kết nối 7 ngày nào.</p>
          <p className="mt-1 text-sm text-muted">
            Khi hai bên cùng chọn &ldquo;Lưu kết nối 7 ngày&rdquo; ở cuối Phiên ghép đội, kênh sẽ
            xuất hiện tại đây.
          </p>
          <Link href={{ pathname: "/drop" }} className={`${actionStyles("secondary", "sm")} mt-4`}>
            Đến Phiên ghép đội
          </Link>
        </div>
      )}

      {!id && channels && channels.length > 0 && (
        <ul className="space-y-3">
          {channels.map((c) => (
            <li key={c.savedConnectionId}>
              <Link
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4 transition-colors hover:bg-surface-sunken"
                href={{ pathname: `/saved-connections/${c.savedConnectionId}` }}
              >
                <div className="space-y-1">
                  <strong className="block text-base text-text">{c.peerAlias}</strong>
                  <span className="block text-xs text-muted">
                    {c.status === "OPEN" && nowMs > 0
                      ? formatRemainingDuration(c.expiresAt, nowMs)
                      : `Hạn trao đổi: ${formatDateTimeGmt7(c.expiresAt)}`}
                  </span>
                </div>
                <StatusBadge status={c.status} label={channelStatusLabel(c.status)} />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {id && channels && !selected && (
        <ErrorAlert
          title="Không tìm thấy kênh kết nối"
          message="Kênh không tồn tại hoặc bạn không phải thành viên của kênh này."
        />
      )}

      {selected && (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-text">{selected.peerAlias}</h2>
                <StatusBadge status={selected.status} label={channelStatusLabel(selected.status)} />
              </div>
              <p className="text-xs text-muted">
                {selected.status === "OPEN" && nowMs > 0
                  ? `${formatRemainingDuration(selected.expiresAt, nowMs)} · Hết hạn lúc ${formatDateTimeGmt7(selected.expiresAt)}`
                  : `Hạn trao đổi: ${formatDateTimeGmt7(selected.expiresAt)}`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={actionStyles("secondary", "sm")}
                disabled={busy}
                onClick={() => setBlockConfirmOpen(true)}
              >
                Chặn bí danh
              </button>
              {selected.status === "OPEN" && (
                <button
                  type="button"
                  className={actionStyles("secondary", "sm")}
                  disabled={busy}
                  onClick={() => setCloseConfirmOpen(true)}
                >
                  Đóng kênh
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
            role="log"
            aria-label="Lịch sử tin nhắn kênh kết nối 7 ngày"
            tabIndex={0}
            className="max-h-[50vh] min-h-[12rem] space-y-3 overflow-y-auto rounded-lg border border-border bg-surface-sunken/40 p-3"
          >
            {messages.length === 0 && (
              <p className="text-sm text-muted">Chưa có tin nhắn nào trong kênh này.</p>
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
                  <span>{formatDateTimeGmt7(m.createdAt)}</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-text">{m.text}</p>
                {!m.isMine && (
                  <button
                    type="button"
                    className="mt-1 text-xs font-medium text-danger underline"
                    onClick={() => {
                      setReportError("");
                      setReportTarget(m);
                    }}
                  >
                    Báo cáo
                  </button>
                )}
              </article>
            ))}
          </div>

          {selected.status === "OPEN" ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
            >
              <div className="flex gap-2">
                <input
                  aria-label="Tin nhắn kênh kết nối"
                  className="min-w-0 flex-1 rounded-md border border-border bg-surface p-3 text-base text-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-focus-ring/40"
                  value={text}
                  readOnly={busy}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Nhắn tin ẩn danh (không gửi SĐT, email hoặc liên kết cá nhân)…"
                />
                <button
                  type="submit"
                  disabled={busy || !text.trim() || draftLength > MAX_MESSAGE_LEN}
                  className={actionStyles("primary")}
                >
                  Gửi
                </button>
              </div>
              <p className="text-xs text-muted">
                {draftLength}/{MAX_MESSAGE_LEN} ký tự · Nhấn Enter để gửi.
              </p>
            </form>
          ) : (
            <p role="status" className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-muted">
              {selected.status === "EXPIRED"
                ? "Kênh đã hết hạn 7 ngày và chuyển sang chế độ chỉ đọc."
                : "Kênh đã đóng và chỉ còn xem lại lịch sử."}
            </p>
          )}
        </div>
      )}

      <ConfirmDialog
        open={closeConfirmOpen}
        onClose={() => {
          if (!busy) setCloseConfirmOpen(false);
        }}
        onConfirm={() => void confirmClose()}
        title="Đóng kênh kết nối này?"
        description="Cả hai bên sẽ không thể gửi thêm tin nhắn. Lịch sử vẫn được giữ ở chế độ chỉ đọc tới hạn lưu."
        confirmLabel="Đóng kênh 7 ngày"
        cancelLabel="Giữ mở"
        irreversible
        loading={busy}
      />

      <ConfirmDialog
        open={blockConfirmOpen}
        onClose={() => {
          if (!busy) setBlockConfirmOpen(false);
        }}
        onConfirm={() => void confirmBlock()}
        title={selected ? `Chặn bí danh ${selected.peerAlias}?` : "Chặn bí danh?"}
        description="Hai bên sẽ không thể trao đổi hoặc được ghép lại trong các phiên sau."
        confirmLabel="Chặn bí danh này"
        cancelLabel="Hủy"
        irreversible
        loading={busy}
      />

      <Dialog
        open={reportTarget !== null}
        onClose={() => {
          if (!busy) setReportTarget(null);
        }}
        title="Báo cáo tin nhắn vi phạm"
        description={
          reportTarget ? `Báo cáo tin nhắn của ${reportTarget.alias} để kiểm duyệt.` : undefined
        }
        closeDisabled={busy}
        footer={
          <>
            <button
              type="button"
              className={actionStyles("secondary", "sm")}
              disabled={busy}
              onClick={() => setReportTarget(null)}
            >
              Hủy
            </button>
            <button
              type="button"
              className={actionStyles("primary", "sm")}
              disabled={busy}
              onClick={() => void submitReport()}
            >
              {busy ? "Đang gửi…" : "Gửi báo cáo"}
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
              {REPORT_REASONS.map((item) => (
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
            />
          </label>
        </div>
      </Dialog>
    </section>
  );
}
