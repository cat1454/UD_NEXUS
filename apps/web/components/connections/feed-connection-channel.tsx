"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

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
import { CHAT_HISTORY_CONSENT_LABEL } from "@/lib/portal/chat-history-consent";
import { openInDock } from "@/components/chat-dock/dock-store";
import { type ActionMenuItem } from "@/components/drop/chat/action-menu";
import { BlockedNotice, ChannelHeader, SourceLine } from "@/components/drop/chat/channel-parts";
import { ChatComposer } from "@/components/drop/chat/chat-composer";
import { ChatLog } from "@/components/drop/chat/chat-log";
import { timeLeftLabel } from "@/components/drop/chat/chat-model";

import {
  FEED_MESSAGE_MAX_LENGTH,
  FEED_STATUS_LABELS,
  feedBadgeStatus,
  formatFeedDateTimeGmt7,
} from "./connection-model";
import { HistoryErrorAlert, historyPlaceholder } from "./history-state";
import { useFeedChannel } from "./use-feed-channel";

export function FeedConnectionChannel({ connectionId }: { readonly connectionId: string }) {
  const channel = useFeedChannel(connectionId);
  const router = useRouter();
  const {
    detail,
    error,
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
  } = channel;
  const historyNote = historyPlaceholder({ loaded: historyLoaded, error: historyError });
  const [revealConfirmOpen, setRevealConfirmOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);

  async function confirmReveal() {
    await channel.toggleReveal(true);
    setRevealConfirmOpen(false);
  }

  async function confirmLeave() {
    await channel.leave();
    setLeaveOpen(false);
  }

  async function confirmBlock() {
    await channel.block();
    setBlockOpen(false);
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

  const timeLine = time ?? { snapshot: null, fallback: "" };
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
            <SourceLine
              source="Bảng tin"
              snapshot={timeLine.snapshot}
              fallback={timeLine.fallback}
              purpose={detail.status === "OPEN" ? "trò chuyện" : undefined}
            />
          </p>
        }
        badge={
          detail.status !== "OPEN" ? (
            <StatusBadge
              status={feedBadgeStatus(detail.status)}
              label={FEED_STATUS_LABELS[detail.status]}
            />
          ) : undefined
        }
        timeLeft={timeLine.snapshot}
        menuLabel={`Thao tác với kênh của ${detail.peerAlias}`}
        menuItems={menuItems}
        popOut={
          hasHistory && !blocked
            ? () => {
                // Thu kênh vào góc màn hình rồi về danh sách: vừa chờ trả lời vừa xem việc khác.
                openInDock({ kind: "feed", id: connectionId, alias: detail.peerAlias });
                router.push("/connections");
              }
            : undefined
        }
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
              <dt className="text-sm text-muted">Họ tên</dt>
              <dd className="font-semibold text-text">{detail.peerIdentity.displayName}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Trường</dt>
              <dd className="text-text">{detail.peerIdentity.university ?? "Chưa rõ"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-sm text-muted">Email liên hệ</dt>
              <dd className="break-all text-text">{detail.peerIdentity.contactEmail}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-text">
            <p className="min-w-0 flex-1">
              Chọn cuộc thi và đặt tên, bạn ấy sẽ vào đội ngay. Liên hệ này đã có trong{" "}
              <Link
                href={{ pathname: "/connections", query: { tab: "contacts" } }}
                className="font-medium text-primary underline underline-offset-4"
              >
                Danh bạ
              </Link>
              .
            </p>
            <Link
              href={{ pathname: "/teams/new", query: { connectionId } }}
              className={actionStyles("primary", "sm")}
            >
              Lập đội cùng liên hệ này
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
                    {timeLeftLabel(revealDeadline)} để quyết định chia sẻ.
                  </strong>
                )}
              </p>
              <p role="status" className="mt-1 text-sm text-muted">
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
                detail.myRevealChoice
                  ? void channel.toggleReveal(false)
                  : setRevealConfirmOpen(true)
              }
            >
              {revealBusy
                ? "Đang lưu…"
                : detail.myRevealChoice
                  ? "Tắt chia sẻ danh tính"
                  : "Bật chia sẻ danh tính"}
            </Button>
          </div>
          <details className="text-sm text-muted">
            <summary className="inline-flex min-h-8 cursor-pointer items-center font-medium text-primary pointer-coarse:min-h-touch">
              Cách hoạt động
            </summary>
            <p className="pt-1">
              Bật được trong 72 giờ trò chuyện và 24 giờ sau đó. Khi cả hai cùng bật, hai bạn thấy
              họ tên, trường và email trường của nhau (chưa có email trường thì dùng email đăng
              nhập). Bên kia chưa bật thì bạn vẫn tắt được.
              {detail.choiceDeadlineAt &&
                ` Hạn chót chọn: ${formatFeedDateTimeGmt7(detail.choiceDeadlineAt)}.`}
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
          className="ui-enter rounded-lg border border-border bg-surface px-4 py-2 text-sm text-text shadow-sm"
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
            <Icon name="alert" className="text-warning-strong" />
            Mất kết nối, đang thử lại… Tin nhắn mới có thể đến chậm vài giây.
          </p>
        )}

        <HistoryErrorAlert error={historyError} onRetry={() => void channel.syncLatestMessages()} />

        <ChatLog
          messages={chatMessages}
          label={`Tin nhắn với ${detail.peerAlias}`}
          className="h-[clamp(18rem,calc(100dvh-24rem),40rem)]"
          older={{
            hasOlder: Boolean(nextCursor),
            loading: loadingOlder,
            onLoad: () => void channel.loadOlder(),
          }}
          emptyState={
            hasHistory && historyNote ? (
              historyNote
            ) : hasHistory ? (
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
            onRetry={() => void syncDetail()}
            retryLabel="Đồng bộ lại"
            blocking={false}
          />
        )}

        {canSend ? (
          <ChatComposer
            value={draft}
            onChange={setDraft}
            onSubmit={() => void channel.sendMessage()}
            label={`Tin nhắn gửi ${detail.peerAlias}`}
            maxLength={FEED_MESSAGE_MAX_LENGTH}
            pending={sending}
            showShortcuts
          />
        ) : (
          !blocked &&
          hasHistory && (
            <p role="status" className="rounded-md bg-surface-sunken px-3 py-2 text-sm text-muted">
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
        onConfirm={() => void confirmReveal()}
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
