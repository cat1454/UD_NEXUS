"use client";
// Một cuộc trò chuyện trong khung nổi. Thành phần này giữ dữ liệu (cùng hook với trang đầy đủ) và luôn
// gắn khi cuộc trò chuyện còn trong khung nổi, kể cả lúc thu nhỏ, để vẫn nhận tin và đếm tin chưa đọc.
// Phần nhìn được đưa (portal) vào hàng khung mở hoặc cột bong bóng tùy trạng thái.
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { ActionMenu, type ActionMenuItem } from "@/components/drop/chat/action-menu";
import { ChatComposer } from "@/components/drop/chat/chat-composer";
import { ChatLog } from "@/components/drop/chat/chat-log";
import {
  formatChatClock,
  formatDeadline,
  timeLeftLabel,
  type ChatMessageView,
  type TimeLeftSnapshot,
} from "@/components/drop/chat/chat-model";
import { ReportDialog } from "@/components/drop/chat/report-dialog";
import {
  SAVED_SOURCE_LABEL,
  savedClosedText,
  useSavedChannel,
} from "@/components/drop/use-saved-channel";
import { FEED_MESSAGE_MAX_LENGTH } from "@/components/connections/connection-model";
import { HistoryErrorAlert, historyPlaceholder } from "@/components/connections/history-state";
import { useFeedChannel } from "@/components/connections/use-feed-channel";
import { Button, ConfirmDialog, ErrorAlert, Icon, LoadingSkeleton } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { CHAT_HISTORY_CONSENT_LABEL } from "@/lib/portal/chat-history-consent";

import { conversationHref, countUnread, type DockEntry } from "./dock-model";
import {
  dispatchDock,
  isDockTrusted,
  openInDock,
  requestDockFocus,
  takePendingFocus,
  trustDockEntry,
} from "./dock-store";
import { isTypingElsewhere } from "./dock-cover";
import { DockBubble, DockWindowFrame } from "./dock-window";

export interface DockSlots {
  readonly windows: HTMLElement | null;
  readonly bubbles: HTMLElement | null;
}

interface HostProps {
  readonly entry: DockEntry;
  readonly slots: DockSlots;
  /** Vị trí trong hàng (khung mở) hoặc cột (bong bóng), dùng làm CSS `order`. */
  readonly order: number;
  /** Đang mở ở trang đầy đủ: giữ dữ liệu nhưng không vẽ để khỏi trùng. */
  readonly hidden: boolean;
}

/**
 * Đồng bộ mốc đã đọc, số chưa đọc và bí danh của một cuộc trò chuyện với kho khung nổi. Trả `true` khi
 * cuộc trò chuyện đã được xác nhận thuộc tài khoản đang đăng nhập (được phép hiện bí danh).
 * `denied`: API trả không có quyền hoặc không tìm thấy kênh.
 */
function useEntrySync(
  entry: DockEntry,
  messages: readonly ChatMessageView[],
  alias: string,
  denied: boolean,
): boolean {
  const loaded = alias !== "";
  const verified = loaded || isDockTrusted(entry.key);

  useEffect(() => {
    if (loaded) trustDockEntry(entry.key);
  }, [entry.key, loaded]);

  // Mục đọc lại từ lần trước mà tài khoản này không mở được (vd. người khác đã đăng nhập trên thẻ này):
  // bỏ khỏi khung nổi, không hiện gì.
  useEffect(() => {
    if (denied && !isDockTrusted(entry.key)) dispatchDock({ type: "close", key: entry.key });
  }, [denied, entry.key]);

  const latest = messages.length > 0 ? messages[messages.length - 1]!.createdAt : null;
  const unread = entry.minimized ? countUnread(messages, entry.seenAt) : 0;

  useEffect(() => {
    if (!latest) return;
    // Đang mở thì đã thấy mọi tin; lần tải đầu (chưa có mốc) lấy tin mới nhất làm mốc.
    if (!entry.minimized || entry.seenAt === null)
      dispatchDock({ type: "seen", key: entry.key, seenAt: latest });
  }, [entry.key, entry.minimized, entry.seenAt, latest]);

  useEffect(() => {
    dispatchDock({ type: "unread", key: entry.key, count: unread, now: Date.now() });
  }, [entry.key, unread]);

  // Có tin mới khi đang thu nhỏ: bật khung lên (không lấy focus), vạch xanh trên đầu khung báo tin mới
  // trong 8 giây rồi tắt. Đang gõ ở chỗ khác (kể cả khung chat khác) thì chỉ nảy huy hiệu, không chiếm chỗ đang gõ.
  const lastUnread = useRef(0);
  useEffect(() => {
    if (
      entry.minimized &&
      unread > lastUnread.current &&
      !isTypingElsewhere(document.activeElement, entry.key)
    )
      dispatchDock({ type: "pop", key: entry.key, now: Date.now() });
    lastUnread.current = unread;
  }, [entry.key, entry.minimized, unread]);
  useEffect(() => {
    if (entry.poppedAt === 0) return undefined;
    const timer = setTimeout(() => dispatchDock({ type: "unpop", key: entry.key }), 8000);
    return () => clearTimeout(timer);
  }, [entry.key, entry.poppedAt]);

  useEffect(() => {
    if (alias) dispatchDock({ type: "alias", key: entry.key, alias });
  }, [alias, entry.key]);

  return verified;
}

interface ViewProps {
  readonly entry: DockEntry;
  readonly slots: DockSlots;
  readonly order: number;
  readonly hidden: boolean;
  readonly title: string;
  readonly source: string;
  readonly timeText?: string;
  readonly timeTone?: "normal" | "warning" | "muted";
  readonly timeLeft?: TimeLeftSnapshot | null;
  readonly menuItems: readonly ActionMenuItem[];
  /** Chưa xác nhận thuộc tài khoản này: chưa hiện bí danh. */
  readonly verified: boolean;
  readonly children: ReactNode;
}

/** Vẽ khung mở hoặc bong bóng vào đúng chỗ, và chuyển focus khi người dùng vừa mở/thu nhỏ. */
function DockView({
  entry,
  slots,
  order,
  hidden,
  title,
  source,
  timeText,
  timeTone,
  timeLeft,
  menuItems,
  verified,
  children,
}: ViewProps) {
  const windowRef = useRef<HTMLElement>(null);
  const bubbleRef = useRef<HTMLButtonElement>(null);
  const expanded = !entry.minimized;
  const slot = hidden ? null : expanded ? slots.windows : slots.bubbles;

  useEffect(() => {
    if (!slot || !takePendingFocus(entry.key)) return;
    if (expanded) {
      const target =
        windowRef.current?.querySelector<HTMLElement>("textarea") ?? windowRef.current ?? null;
      target?.focus({ preventScroll: true });
    } else {
      bubbleRef.current?.focus({ preventScroll: true });
    }
  });

  if (!slot) return null;

  const minimize = () => {
    requestDockFocus(entry.key);
    dispatchDock({ type: "minimize", key: entry.key, now: Date.now() });
  };
  const close = () => {
    requestDockFocus("launcher");
    dispatchDock({ type: "close", key: entry.key });
  };

  return createPortal(
    <div style={{ order }} data-dock-key={entry.key} className="flex items-end">
      {expanded ? (
        <DockWindowFrame
          ref={windowRef}
          title={verified ? title : "Đang tải trò chuyện…"}
          source={source}
          timeText={timeText}
          timeTone={timeTone}
          timeLeft={timeLeft}
          fullHref={conversationHref(entry)}
          menuItems={menuItems}
          onMinimize={minimize}
          onClose={close}
          animate={entry.changedAt !== 0}
          fresh={entry.poppedAt !== 0}
        >
          {children}
        </DockWindowFrame>
      ) : (
        <DockBubble
          alias={verified ? entry.alias || title : ""}
          unread={entry.unread}
          onOpen={() => openInDock({ kind: entry.kind, id: entry.id, alias: entry.alias })}
          onClose={close}
          bump={entry.bumpedAt !== 0}
          animate={entry.changedAt !== 0}
          buttonRef={bubbleRef}
        />
      )}
    </div>,
    slot,
  );
}

function Notice({ children }: { readonly children: ReactNode }) {
  return (
    <p
      role="status"
      className="ui-enter border-b border-border bg-surface px-3 py-2 text-sm text-text"
    >
      {children}
    </p>
  );
}

function ReadOnlyLine({ children }: { readonly children: ReactNode }) {
  return (
    <p
      role="status"
      className="border-t border-border bg-surface-sunken px-3 py-2 text-sm text-muted"
    >
      {children}
    </p>
  );
}

function Unavailable({ message, href }: { readonly message: string; readonly href: string }) {
  return (
    <div className="flex flex-1 flex-col items-start gap-3 p-4 text-sm text-text">
      <p className="font-semibold">Không mở được kênh này</p>
      <p className="text-muted">{message} Kênh có thể đã đóng hoặc bạn không còn trong kênh.</p>
      <Link
        href={{ pathname: href }}
        className="font-medium text-primary underline underline-offset-4"
      >
        Về danh sách kết nối
      </Link>
    </div>
  );
}

function BlockedLine({ alias }: { readonly alias: string }) {
  return (
    <p
      role="status"
      className="ui-enter flex items-start gap-2 border-b border-border bg-surface px-3 py-2 text-sm text-text"
    >
      <Icon name="check" className="mt-1 text-success" />
      <span>
        <span className="font-semibold">Đã chặn {alias}.</span> Bạn sẽ không nhận tin từ bí danh này
        nữa.
      </span>
    </p>
  );
}

export function FeedDockConversation({ entry, slots, order, hidden }: HostProps) {
  const channel = useFeedChannel(entry.id, { isActive: !entry.minimized && !hidden });
  const {
    detail,
    error,
    notice,
    terminalError,
    blocked,
    canSend,
    canReveal,
    clock,
    time,
    revealDeadline,
    title,
    realtimeState,
    chatMessages,
    hasHistory,
    historyLoaded,
    historyError,
  } = channel;
  const historyNote = historyPlaceholder({ loaded: historyLoaded, error: historyError });
  const [revealOpen, setRevealOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const verified = useEntrySync(
    entry,
    chatMessages,
    detail?.peerAlias ?? "",
    Boolean(terminalError),
  );

  const alias = detail?.peerAlias ?? entry.alias;
  const snapshot = time?.snapshot ?? null;
  const counting = snapshot && snapshot.tone !== "expired";
  const menuItems: ActionMenuItem[] = detail
    ? [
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
      ]
    : [];

  let body: ReactNode;
  if (terminalError) {
    body = <Unavailable message={terminalError} href="/connections" />;
  } else if (!detail) {
    body = error ? (
      <div className="p-3">
        <ErrorAlert
          message={error}
          onRetry={() => void channel.syncDetail()}
          retryLabel="Tải lại"
          blocking={false}
        />
      </div>
    ) : (
      <LoadingSkeleton variant="lines" count={4} label="Đang tải trò chuyện" className="p-3" />
    );
  } else {
    body = (
      <>
        {blocked && <BlockedLine alias={detail.peerAlias} />}
        {!blocked && detail.revealed && detail.peerIdentity && (
          <p className="flex items-start gap-2 border-b border-border bg-success-subtle px-3 py-2 text-sm text-text">
            <Icon name="check" className="mt-1 text-success" />
            <span>
              Hai bạn đã xem danh tính nhau.{" "}
              <Link
                href={{ pathname: conversationHref(entry) }}
                className="font-medium whitespace-nowrap text-primary underline underline-offset-4"
              >
                Xem liên hệ
              </Link>
            </span>
          </p>
        )}
        {!blocked && !detail.revealed && canReveal && (
          <section
            aria-label="Xem danh tính nhau"
            className={cx(
              "flex items-center gap-2 border-b px-3 py-2",
              clock?.showReminder12h
                ? "border-warning-strong bg-warning-subtle"
                : "border-border bg-primary-subtle",
            )}
          >
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-semibold text-text">Xem danh tính nhau?</p>
              <p className={clock?.showReminder12h ? "text-warning" : "text-muted"}>
                {detail.myRevealChoice
                  ? "Bạn đã bật. Bên kia không biết cho tới khi cũng bật."
                  : revealDeadline && revealDeadline.tone !== "expired"
                    ? `${timeLeftLabel(revealDeadline)} để chọn, hạn ${formatDeadline(detail.choiceDeadlineAt)}.`
                    : "Cả hai cùng bật thì thấy họ tên, trường, email."}
              </p>
            </div>
            <Button
              size="sm"
              variant={detail.myRevealChoice ? "secondary" : "primary"}
              loading={channel.revealBusy}
              onClick={() =>
                detail.myRevealChoice ? void channel.toggleReveal(false) : setRevealOpen(true)
              }
            >
              {channel.revealBusy ? "Đang lưu…" : detail.myRevealChoice ? "Tắt" : "Bật"}
            </Button>
          </section>
        )}
        {notice && <Notice>{notice}</Notice>}
        {canSend && realtimeState === "offline" && (
          <p
            role="status"
            className="flex items-center gap-2 border-b border-border px-3 py-2 text-sm text-muted"
          >
            <Icon name="alert" className="text-warning-strong" />
            Mất kết nối, đang thử lại…
          </p>
        )}
        {historyError && (
          <div className="border-b border-border p-2">
            <HistoryErrorAlert
              error={historyError}
              onRetry={() => void channel.syncLatestMessages()}
            />
          </div>
        )}
        <ChatLog
          variant="flush"
          messages={chatMessages}
          label={`Tin nhắn với ${detail.peerAlias}`}
          className="min-h-0 flex-1"
          older={{
            hasOlder: Boolean(channel.nextCursor),
            loading: channel.loadingOlder,
            onLoad: () => void channel.loadOlder(),
          }}
          emptyState={
            hasHistory && historyNote ? (
              historyNote
            ) : hasHistory ? (
              <>
                <span className="block font-medium text-text">Chưa có tin nhắn nào</span>
                {canSend ? "Chào một câu để bắt đầu." : null}
              </>
            ) : (
              <span className="block font-medium text-text">
                {detail.status === "REQUESTED" ? "Yêu cầu đang chờ trả lời" : "Yêu cầu đã hết hạn"}
              </span>
            )
          }
        />
        {error && (
          <div className="border-t border-border p-2">
            <ErrorAlert
              message={error}
              action={
                channel.needsChatHistoryConsent ? (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={channel.consentBusy}
                    onClick={() => void channel.acceptChatHistoryConsent()}
                  >
                    {CHAT_HISTORY_CONSENT_LABEL}
                  </Button>
                ) : undefined
              }
              onRetry={() => void channel.syncDetail()}
              retryLabel="Đồng bộ lại"
              blocking={false}
            />
          </div>
        )}
        {canSend ? (
          <div className="border-t border-border p-2">
            <ChatComposer
              value={channel.draft}
              onChange={channel.setDraft}
              onSubmit={() => void channel.sendMessage()}
              label={`Tin nhắn gửi ${detail.peerAlias}`}
              maxLength={FEED_MESSAGE_MAX_LENGTH}
              pending={channel.sending}
            />
          </div>
        ) : (
          !blocked &&
          hasHistory && (
            <ReadOnlyLine>
              {detail.status === "EXPIRED"
                ? "Kênh đã hết 72 giờ, chỉ đọc."
                : "Kênh không còn nhận tin nhắn mới."}
            </ReadOnlyLine>
          )
        )}
      </>
    );
  }

  return (
    <>
      <DockView
        entry={entry}
        slots={slots}
        order={order}
        hidden={hidden}
        title={title || alias}
        source="Bảng tin"
        timeText={snapshot ? timeLeftLabel(snapshot) : time?.fallback}
        timeTone={counting ? (snapshot.tone === "warning" ? "warning" : "normal") : "muted"}
        timeLeft={snapshot}
        menuItems={menuItems}
        verified={verified}
      >
        {body}
      </DockView>
      {detail && (
        <>
          <ConfirmDialog
            open={revealOpen}
            onClose={() => {
              if (!channel.revealBusy) setRevealOpen(false);
            }}
            onConfirm={() => void channel.toggleReveal(true).then(() => setRevealOpen(false))}
            title="Bật Xem danh tính?"
            description="Nếu bên kia cũng đã bật, hai bạn thấy họ tên, trường và email của nhau ngay và không ẩn lại được. Khi bên kia chưa bật, bạn vẫn tắt được."
            confirmLabel="Bật Xem danh tính"
            cancelLabel="Để sau"
            loading={channel.revealBusy}
          />
          <ConfirmDialog
            open={leaveOpen}
            onClose={() => {
              if (!channel.actionBusy) setLeaveOpen(false);
            }}
            onConfirm={() => void channel.leave().then(() => setLeaveOpen(false))}
            title="Rời kênh trò chuyện?"
            description="Kênh sẽ đóng với cả hai bên và không gửi thông báo từ chối tới bên kia."
            confirmLabel="Rời kênh này"
            cancelLabel="Ở lại"
            irreversible
            loading={channel.actionBusy}
          />
          <ConfirmDialog
            open={blockOpen}
            onClose={() => {
              if (!channel.actionBusy) setBlockOpen(false);
            }}
            onConfirm={() => void channel.block().then(() => setBlockOpen(false))}
            title={`Chặn ${detail.peerAlias}?`}
            description="Kênh này sẽ bị ẩn và hai bạn không tương tác ẩn danh với nhau được nữa."
            confirmLabel="Chặn bí danh này"
            cancelLabel="Hủy"
            irreversible
            loading={channel.actionBusy}
          />
        </>
      )}
    </>
  );
}

export function SavedDockConversation({ entry, slots, order, hidden }: HostProps) {
  const channel = useSavedChannel(entry.id, { isActive: !entry.minimized && !hidden });
  const { channels, selected, error, notice, blocked, isOpen, snapshot, chatMessages } = channel;
  const [closeOpen, setCloseOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ChatMessageView | null>(null);
  const verified = useEntrySync(
    entry,
    chatMessages,
    selected?.peerAlias ?? "",
    Boolean(channels && !selected),
  );

  const alias = selected?.peerAlias ?? entry.alias;
  const counting = snapshot && snapshot.tone !== "expired";
  const menuItems: ActionMenuItem[] = selected
    ? [
        ...(channel.latestPeerMessage
          ? [
              {
                key: "report",
                label: "Báo cáo tin gần nhất",
                onSelect: () => setReportTarget(channel.latestPeerMessage ?? null),
              },
            ]
          : []),
        ...(isOpen
          ? [{ key: "close", label: "Đóng kênh", onSelect: () => setCloseOpen(true) }]
          : []),
        ...(!blocked
          ? [
              {
                key: "block",
                label: `Chặn ${selected.peerAlias}`,
                tone: "danger" as const,
                onSelect: () => setBlockOpen(true),
              },
            ]
          : []),
      ]
    : [];

  let body: ReactNode;
  if (!channels) {
    body = error ? (
      <div className="p-3">
        <ErrorAlert
          message={error}
          onRetry={channel.reload}
          retryLabel="Tải lại"
          blocking={false}
        />
      </div>
    ) : (
      <LoadingSkeleton variant="lines" count={4} label="Đang tải trò chuyện" className="p-3" />
    );
  } else if (!selected) {
    body = <Unavailable message="Không tìm thấy kênh kết nối này." href="/saved-connections" />;
  } else {
    body = (
      <>
        {blocked && <BlockedLine alias={selected.peerAlias} />}
        {notice && <Notice>{notice}</Notice>}
        <ChatLog
          variant="flush"
          messages={chatMessages}
          label={`Tin nhắn với ${selected.peerAlias}`}
          className="min-h-0 flex-1"
          older={{
            hasOlder: Boolean(channel.nextCursor),
            loading: channel.loadingOlder,
            onLoad: () => void channel.loadOlder(),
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
                variant="compact"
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
          <div className="border-t border-border p-2">
            <ErrorAlert
              message={error}
              action={
                channel.needsChatHistoryConsent ? (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={channel.consentBusy}
                    onClick={() => void channel.acceptChatHistoryConsent()}
                  >
                    {CHAT_HISTORY_CONSENT_LABEL}
                  </Button>
                ) : undefined
              }
              onRetry={channel.reload}
              retryLabel="Tải lại"
              blocking={false}
            />
          </div>
        )}
        {isOpen ? (
          <div className="border-t border-border p-2">
            <ChatComposer
              value={channel.text}
              onChange={channel.setText}
              onSubmit={() => void channel.sendMessage()}
              label={`Tin nhắn gửi ${selected.peerAlias}`}
              pending={channel.sending}
            />
          </div>
        ) : (
          !blocked && (
            <ReadOnlyLine>
              {selected.status === "EXPIRED"
                ? "Kênh đã hết 7 ngày, chỉ đọc."
                : "Kênh đã đóng, chỉ còn xem lại lịch sử."}
            </ReadOnlyLine>
          )
        )}
      </>
    );
  }

  return (
    <>
      <DockView
        entry={entry}
        slots={slots}
        order={order}
        hidden={hidden}
        title={alias}
        source={SAVED_SOURCE_LABEL}
        timeText={
          snapshot
            ? timeLeftLabel(snapshot)
            : selected
              ? savedClosedText(selected.status)
              : undefined
        }
        timeTone={counting ? (snapshot.tone === "warning" ? "warning" : "normal") : "muted"}
        timeLeft={snapshot}
        menuItems={menuItems}
        verified={verified}
      >
        {body}
      </DockView>
      {selected && (
        <>
          <ConfirmDialog
            open={closeOpen}
            onClose={() => {
              if (!channel.actionBusy) setCloseOpen(false);
            }}
            onConfirm={() => void channel.close().then(() => setCloseOpen(false))}
            title="Đóng kênh kết nối này?"
            description="Cả hai bên sẽ không gửi thêm tin được. Lịch sử vẫn xem lại được tới hết hạn lưu."
            confirmLabel="Đóng kênh 7 ngày"
            cancelLabel="Giữ mở"
            irreversible
            loading={channel.actionBusy}
          />
          <ConfirmDialog
            open={blockOpen}
            onClose={() => {
              if (!channel.actionBusy) setBlockOpen(false);
            }}
            onConfirm={() => void channel.block().then(() => setBlockOpen(false))}
            title={`Chặn ${selected.peerAlias}?`}
            description="Hai bạn sẽ không trao đổi được nữa và không được ghép lại ở các phiên sau."
            confirmLabel="Chặn bí danh này"
            cancelLabel="Hủy"
            irreversible
            loading={channel.actionBusy}
          />
        </>
      )}
      {reportTarget && (
        <ReportDialog
          key={reportTarget.id}
          open
          author={reportTarget.author}
          excerpt={reportTarget.text}
          onClose={() => setReportTarget(null)}
          onSubmit={async (reason, note) => {
            const problem = await channel.report(reportTarget, reason, note);
            if (!problem) setReportTarget(null);
            return problem;
          }}
        />
      )}
    </>
  );
}
