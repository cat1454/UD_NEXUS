"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  Icon,
  LoadingSkeleton,
  NotFoundState,
  StatusBadge,
} from "@/components/ui";
import { AliasBlockConfirmDialog, ReportDialog } from "@/components/moderation";
import { actionStyles } from "@/components/ui/action-styles";
import { DockLink } from "@/components/chat-dock/dock-link";
import { openInDock } from "@/components/chat-dock/dock-store";
import { requestPortalJson as api } from "@/lib/portal/api-client";
import { CHAT_HISTORY_CONSENT_LABEL } from "@/lib/portal/chat-history-consent";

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
  describeTimeLeft,
  formatChatClock,
  formatDeadline,
  type ChatMessageView,
} from "./chat/chat-model";
import {
  SAVED_CONNECTIONS_URL as url,
  SAVED_SOURCE_LABEL as SOURCE_LABEL,
  SAVED_TOTAL_MS,
  SAVED_WARNING_MS,
  savedClosedText as closedText,
  useNowMs,
  useSavedChannel,
  type SavedChannelItem,
} from "./use-saved-channel";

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
        <nav aria-label="Đường dẫn" className="text-sm text-muted">
          <Link
            href={{ pathname: "/drop" }}
            className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
          >
            Phiên ghép đội
          </Link>
          <span aria-hidden="true"> / </span>
          <span className="text-text">Kết nối 7 ngày</span>
        </nav>
        <h1 className="text-2xl text-text sm:text-3xl">Kết nối 7 ngày</h1>
        <p className="text-muted">
          Khi hai bạn cùng chọn Lưu kết nối ở cuối phiên ghép đội, kênh ẩn danh mở thêm 7 ngày để
          trao đổi rồi mới quyết định.
        </p>
        <p className="hidden text-sm text-muted lg:pointer-fine:block">
          Bấm vào một kênh để mở ở góc màn hình. Khung vẫn mở khi bạn sang trang khác.
        </p>
        <Link
          href={{ pathname: "/connections" }}
          className="inline-flex min-h-touch w-fit items-center gap-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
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
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <DockLink
                      href={`/saved-connections/${c.savedConnectionId}`}
                      conversation={{
                        kind: "saved",
                        id: c.savedConnectionId,
                        alias: c.peerAlias,
                      }}
                      className="font-semibold text-text no-underline after:absolute after:inset-0 after:rounded-lg hover:text-primary"
                    >
                      {c.peerAlias}
                    </DockLink>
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
  const channel = useSavedChannel(id);
  const router = useRouter();
  const {
    channels,
    selected,
    error,
    notice,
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
    setNotice,
  } = channel;
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<ChatMessageView | null>(null);

  async function confirmClose() {
    await channel.close();
    setCloseConfirmOpen(false);
  }

  if (error && !channels) {
    return (
      <div className="mx-auto max-w-3xl">
        <h1 className="sr-only">Kết nối 7 ngày</h1>
        <ErrorAlert message={error} onRetry={reload} retryLabel="Tải lại" />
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
          <p className="flex flex-wrap gap-x-2">
            <SourceLine
              source={SOURCE_LABEL}
              snapshot={snapshot}
              fallback={closedText(selected.status)}
            />
            {selected.status === "OPEN" && (
              <span className="text-sm text-muted max-sm:hidden">
                · hết hạn lúc {formatDeadline(selected.expiresAt)}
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
        popOut={
          blocked
            ? undefined
            : () => {
                // Thu kênh vào góc màn hình rồi về danh sách: vừa chờ trả lời vừa xem việc khác.
                openInDock({ kind: "saved", id, alias: selected.peerAlias });
                router.push("/saved-connections");
              }
        }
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
          className="ui-enter rounded-lg border border-border bg-surface px-4 py-2 text-sm text-text shadow-sm"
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
            blocking={false}
            onRetry={reload}
            retryLabel="Tải lại"
          />
        )}

        {isOpen ? (
          <ChatComposer
            value={text}
            onChange={setText}
            onSubmit={() => void channel.sendMessage()}
            label={`Tin nhắn gửi ${selected.peerAlias}`}
            pending={sending}
            hint="Enter để gửi, Shift+Enter xuống dòng. Không gửi số điện thoại, email hay liên kết cá nhân."
          />
        ) : (
          !blocked && (
            <p role="status" className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-muted">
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

      <AliasBlockConfirmDialog
        open={blockConfirmOpen}
        onClose={() => {
          setBlockConfirmOpen(false);
        }}
        contextType="SAVED_CONNECTION"
        contextId={id}
        alias={selected.peerAlias}
        title={`Chặn bí danh ${selected.peerAlias}?`}
        description="Hai bạn sẽ không trao đổi được nữa và không được ghép lại ở các phiên sau."
        confirmLabel="Chặn bí danh này"
        cancelLabel="Hủy"
        onSuccess={() => {
          setNotice(`Đã chặn bí danh ${selected.peerAlias}.`);
          markBlocked();
        }}
      />

      <ReportDialog
        open={reportTarget !== null}
        onClose={() => setReportTarget(null)}
        targetType="SAVED_CONNECTION_MESSAGE"
        targetId={reportTarget?.id ?? ""}
        targetLabel={
          reportTarget ? `tin nhắn của ${reportTarget.author} để kiểm duyệt` : "tin nhắn"
        }
        title="Báo cáo tin nhắn vi phạm"
        description={
          reportTarget ? `Báo cáo tin nhắn của ${reportTarget.author} để kiểm duyệt.` : undefined
        }
        initialReason="HARASSMENT"
        closeLabel="Hủy"
        reasonLabel="Lý do báo cáo"
        noteLabel="Ghi chú thêm (tùy chọn)"
        onSuccess={() => {
          if (reportTarget)
            setNotice(
              `Đã gửi báo cáo tin của ${reportTarget.author}. Bộ phận kiểm duyệt sẽ xem xét.`,
            );
          setReportTarget(null);
        }}
      />
    </div>
  );
}
