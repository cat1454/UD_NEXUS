"use client";
// Các mảnh giao diện chung của kênh trò chuyện và danh sách kết nối: ảnh đại diện chữ cái, thanh thời
// gian còn lại, đầu kênh (bí danh, nguồn, hạn, nút "⋯") và màn xác nhận đã chặn.
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Icon } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";

import { ActionMenu, type ActionMenuItem } from "./action-menu";
import {
  aliasAvatarTone,
  initialsOf,
  timeLeftLabel,
  type TimeLeftSnapshot,
  type TimeLeftTone,
} from "./chat-model";

const BAR_TONE: Record<TimeLeftTone, string> = {
  normal: "bg-primary",
  warning: "bg-warning-strong",
  expired: "bg-muted",
};

// Đồng hồ: chữ thường màu chữ chính, chuyển màu cảnh báo khi sắp hết; không dùng đỏ (§11).
const TEXT_TONE: Record<TimeLeftTone, string> = {
  normal: "text-text",
  warning: "text-warning",
  expired: "text-muted",
};

export function AliasAvatar({
  name,
  size = "md",
}: {
  readonly name: string;
  readonly size?: "md" | "lg";
}) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold",
        aliasAvatarTone(name),
        size === "lg" ? "size-11 text-sm" : "size-10 text-sm",
      )}
    >
      {initialsOf(name)}
    </span>
  );
}

/** Thanh mảnh thể hiện phần thời gian còn lại; chỉ để nhìn, chữ đi kèm đã nói đủ ý. */
export function TimeLeftBar({
  snapshot,
  className,
}: {
  readonly snapshot: TimeLeftSnapshot | null;
  readonly className?: string;
}) {
  if (!snapshot || snapshot.percent === null) return null;
  return (
    <span
      aria-hidden="true"
      className={cx(
        "ui-bar-track block h-1 w-full overflow-hidden rounded-full bg-surface-sunken",
        className,
      )}
    >
      <span
        className={cx(
          "ui-bar-fill block h-full rounded-full transition-[width] duration-(--duration-base) motion-reduce:transition-none",
          BAR_TONE[snapshot.tone],
        )}
        style={{ width: `${snapshot.percent}%` }}
      />
    </span>
  );
}

/** "Bảng tin · ⏱ Còn 9 giờ": nguồn xám, đồng hồ có biểu tượng và chữ "Còn", màu theo mức còn lại. */
export function SourceLine({
  source,
  snapshot,
  fallback,
  purpose,
  detail,
  className,
}: {
  readonly source: string;
  readonly snapshot: TimeLeftSnapshot | null;
  /** Chữ thay cho thời gian còn lại khi kênh đã đóng hoặc chưa có hạn. */
  readonly fallback?: string;
  /** Nói rõ thời gian còn lại dùng cho việc gì, ví dụ "trò chuyện". */
  readonly purpose?: string;
  /** Mốc hết hạn đầy đủ, đứng sau thời gian còn lại (ẩn trên màn hình hẹp). */
  readonly detail?: string;
  readonly className?: string;
}) {
  const counting = snapshot && snapshot.tone !== "expired";
  const tail = snapshot
    ? `${timeLeftLabel(snapshot)}${counting && purpose ? ` ${purpose}` : ""}`
    : fallback;
  // Khi dòng hẹp, phần "Còn …" xuống hàng gọn gàng: dấu chấm ngăn cách nằm trong khoảng lề âm nên
  // bị cắt khi phần sau đứng đầu dòng, không còn dấu "·" treo ở cuối dòng trên.
  return (
    <span className={cx("block overflow-hidden text-sm", className)}>
      <span className="-ml-4 flex flex-wrap items-center">
        <span className="ml-4 text-muted">{source}</span>
        {tail && (
          <span
            className={cx(
              "relative ml-4 inline-flex items-center gap-1 font-medium before:absolute before:-left-3 before:font-normal before:text-muted before:content-['·'_/_'']",
              snapshot ? TEXT_TONE[snapshot.tone] : "text-muted",
            )}
          >
            {counting && <Icon name="clock" />}
            {tail}
          </span>
        )}
        {detail && (
          <span className="relative ml-4 text-muted before:absolute before:-left-3 before:content-['·'_/_''] max-sm:hidden">
            {detail}
          </span>
        )}
      </span>
    </span>
  );
}

export interface ChannelHeaderProps {
  readonly backHref: Route;
  readonly backLabel: string;
  /** Bí danh (hoặc họ tên khi đã định danh) làm tiêu đề h1. */
  readonly title: string;
  /** Dòng phụ: nguồn và thời gian còn lại. */
  readonly meta: ReactNode;
  readonly badge?: ReactNode;
  readonly timeLeft?: TimeLeftSnapshot | null;
  readonly menuLabel?: string;
  readonly menuItems?: readonly ActionMenuItem[];
  /** Nút "Mở trong khung nổi" (chỉ hiện trên máy tính có chuột). */
  readonly popOut?: () => void;
}

export function ChannelHeader({
  backHref,
  backLabel,
  title,
  meta,
  badge,
  timeLeft,
  menuLabel = "Thao tác với kênh",
  menuItems = [],
  popOut,
}: ChannelHeaderProps) {
  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-center gap-2 sm:gap-3">
        <Link
          href={backHref}
          aria-label={backLabel}
          className="inline-flex min-h-touch min-w-touch shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-sunken hover:text-text"
        >
          <Icon name="arrow-right" className="size-5 rotate-180" />
        </Link>
        <AliasAvatar name={title} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="min-w-0 truncate text-xl text-text sm:text-2xl">{title}</h1>
            {badge}
          </div>
          {meta}
        </div>
        {popOut && (
          <span className="hidden shrink-0 lg:pointer-fine:inline-flex">
            <button type="button" onClick={popOut} className={actionStyles("secondary", "sm")}>
              Mở trong khung nổi
            </button>
          </span>
        )}
        <ActionMenu label={menuLabel} items={menuItems} variant="default" />
      </div>
      <TimeLeftBar snapshot={timeLeft ?? null} />
    </header>
  );
}

/** Màn xác nhận dịu sau khi chặn: không phải lỗi, nói rõ chuyện gì đã xảy ra và lối đi tiếp. */
export function BlockedNotice({
  alias,
  backHref,
  backLabel,
}: {
  readonly alias: string;
  readonly backHref: Route;
  readonly backLabel: string;
}) {
  return (
    <section
      role="status"
      className="ui-enter flex flex-col items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-sm sm:flex-row sm:items-center"
    >
      <span
        aria-hidden="true"
        className="ui-pop inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-success-subtle text-success"
      >
        <Icon name="check" className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-text">Đã chặn {alias}</p>
        <p className="text-sm text-muted">
          Bạn sẽ không nhận tin từ bí danh này nữa. Kênh chuyển sang chỉ đọc.
        </p>
      </div>
      <Link href={backHref} className={actionStyles("secondary", "sm")}>
        {backLabel}
      </Link>
    </section>
  );
}
