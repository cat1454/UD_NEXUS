"use client";
// Danh sách thông báo (SC-19): tiêu đề luôn thẳng một trục, trạng thái, giờ và liên kết nằm ở dòng cuối.
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";

import { formatNotificationTime, safeNotificationLink, type Notice } from "./notification-api";

interface NoticeListProps {
  readonly items: readonly Notice[];
  readonly isBusy: (id: string) => boolean;
  readonly onMarkRead: (id: string) => void;
}

export function NoticeList({ items, isBusy, onMarkRead }: NoticeListProps) {
  return (
    <ul className="min-w-0 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
      {items.map((notice) => (
        <NoticeRow
          key={notice.id}
          notice={notice}
          busy={isBusy(notice.id)}
          onMarkRead={() => onMarkRead(notice.id)}
        />
      ))}
    </ul>
  );
}

function NoticeRow({
  notice,
  busy,
  onMarkRead,
}: {
  readonly notice: Notice;
  readonly busy: boolean;
  readonly onMarkRead: () => void;
}) {
  const href = safeNotificationLink(notice.link);
  const isUnread = !notice.readAt;
  return (
    <li
      className={cx(
        "min-w-0 border-l-4 p-4",
        isUnread ? "border-l-primary bg-primary-subtle/35" : "border-l-transparent",
      )}
    >
      <p className={cx("[overflow-wrap:anywhere]", isUnread ? "font-semibold" : "font-medium")}>
        {notice.title}
      </p>
      {notice.body && (
        <p className="mt-1 whitespace-pre-wrap text-muted [overflow-wrap:anywhere]">
          {notice.body}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
          {isUnread ? (
            <span className="inline-flex items-center gap-1 font-medium text-primary">
              <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
              Chưa đọc
            </span>
          ) : (
            <span>Đã đọc</span>
          )}
          <span aria-hidden="true">·</span>
          <time dateTime={notice.createdAt}>{formatNotificationTime(notice.createdAt)}</time>
        </p>
        <div className="flex flex-wrap items-center gap-x-4">
          {isUnread && (
            <Button
              variant="text"
              size="sm"
              className="px-0"
              aria-disabled={busy || undefined}
              aria-busy={busy || undefined}
              onClick={onMarkRead}
            >
              Đánh dấu đã đọc
            </Button>
          )}
          {href && (
            <Link
              className="inline-flex min-h-8 items-center gap-1 text-sm font-semibold text-primary hover:underline pointer-coarse:min-h-touch"
              href={{ pathname: href }}
            >
              Mở nội dung
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path d="M3 8h9M8 4l4 4-4 4" />
              </svg>
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}
