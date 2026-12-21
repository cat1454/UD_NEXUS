"use client";
// Liên kết tới một kênh trò chuyện. Trên máy tính (từ lg, có chuột) khi khung nổi đang hiện, bấm thường sẽ
// mở cuộc trò chuyện ở góc màn hình để người dùng vẫn ở lại trang đang xem; Ctrl/Cmd/Shift/chuột giữa và
// màn hình nhỏ vẫn chuyển sang trang đầy đủ như liên kết bình thường.
import type { Route } from "next";
import Link from "next/link";
import type { MouseEvent, ReactNode } from "react";

import type { DockConversationRef } from "./dock-model";
import { isDockActive, openInDock } from "./dock-store";

export interface DockLinkProps {
  readonly href: string;
  readonly conversation: DockConversationRef;
  readonly className?: string;
  readonly children: ReactNode;
}

/** Bấm chuột trái không kèm phím bổ trợ: hành vi "mở tại chỗ" mới thay thế được điều hướng. */
export function isPlainClick(event: {
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly defaultPrevented: boolean;
}): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export function DockLink({ href, conversation, className, children }: DockLinkProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!isPlainClick(event) || !isDockActive()) return;
    event.preventDefault();
    openInDock(conversation);
  }
  return (
    <Link href={href as Route} onClick={handleClick} className={className}>
      {children}
    </Link>
  );
}
