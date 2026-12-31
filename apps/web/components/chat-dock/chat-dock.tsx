"use client";
// Khung trò chuyện nổi kiểu Facebook web (#360): mở cuộc trò chuyện ở góc dưới bên phải và giữ nguyên khi
// chuyển trang, để sinh viên vừa chờ trả lời vừa xem việc khác. Chỉ có trên máy tính (từ lg, có chuột);
// ẩn ở màn tập trung (phòng thảo luận, trang kênh đầy đủ, soạn bài) và với khách.
import { useEffect, useState } from "react";

import { FeedDockConversation, SavedDockConversation } from "./dock-conversation";
import { dockKeysCovering } from "./dock-cover";
import { DockLauncher } from "./dock-launcher";
import { dockLayout, fullPageKey, isDockHidden, totalUnread, type DockState } from "./dock-model";
import {
  markDockActive,
  minimizeDock,
  useDockState,
  useHasRoomForTwoWindows,
  useIsDesktop,
} from "./dock-store";

export interface ChatDockProps {
  /** Đường dẫn hiện tại (usePathname của khung ứng dụng). */
  readonly path: string;
}

/** Câu thông báo cho trình đọc màn hình khi cuộc trò chuyện đang thu nhỏ có tin mới. */
export function latestUnreadAnnouncement(state: DockState): string {
  const popped = state.entries
    .filter((entry) => !entry.minimized && entry.poppedAt > 0)
    .sort((a, b) => b.poppedAt - a.poppedAt)[0];
  if (popped) return `Tin nhắn mới từ ${popped.alias || "một cuộc trò chuyện"}`;
  const latest = state.entries
    .filter((entry) => entry.minimized && entry.unread > 0)
    .sort((a, b) => b.bumpedAt - a.bumpedAt)[0];
  if (!latest) return "";
  return `${latest.alias || "Trò chuyện"}: ${latest.unread} tin chưa đọc`;
}

export function ChatDock({ path }: ChatDockProps) {
  const isDesktop = useIsDesktop();
  const state = useDockState();
  const hidden = isDockHidden(path, isDesktop);
  const [windowsSlot, setWindowsSlot] = useState<HTMLDivElement | null>(null);
  const [bubblesSlot, setBubblesSlot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (hidden) return undefined;
    markDockActive(true);
    // Chân trang chừa chỗ cho nút Tin nhắn và bong bóng ở góc dưới (app/globals.css).
    document.documentElement.dataset.chatDock = "on";
    return () => {
      markDockActive(false);
      delete document.documentElement.dataset.chatDock;
    };
  }, [hidden]);

  // Bàn phím đi tới một nút hoặc ô đang nằm dưới khung chat: thu khung đó lại để thấy chỗ đang focus.
  useEffect(() => {
    if (hidden) return undefined;
    let frame = 0;
    function handleFocus(event: FocusEvent) {
      const target = event.target;
      if (!(target instanceof Element) || target.closest("[data-dock-key], dialog")) return;
      cancelAnimationFrame(frame);
      // Chờ trình duyệt cuộn phần tử vào khung nhìn rồi mới xét có bị che không.
      frame = requestAnimationFrame(() => {
        for (const key of dockKeysCovering(target)) minimizeDock(key);
      });
    }
    document.addEventListener("focusin", handleFocus);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("focusin", handleFocus);
    };
  }, [hidden]);

  const hiddenKey = fullPageKey(path);
  const layout = dockLayout(state, hiddenKey);
  const hasRoomForTwo = useHasRoomForTwoWindows();
  // Khung mới nhất nằm cuối hàng; màn hình hẹp thì thu khung cũ hơn thành bong bóng.
  const crowdedKey =
    !hidden && !hasRoomForTwo && layout.windows.length > 1 && layout.windows[0]!.key;
  useEffect(() => {
    if (crowdedKey) minimizeDock(crowdedKey);
  }, [crowdedKey]);

  if (hidden) return null;

  const slots = { windows: windowsSlot, bubbles: bubblesSlot };
  const openKeys = new Set(state.entries.map((entry) => entry.key));

  return (
    <>
      <aside
        aria-label="Trò chuyện nổi"
        className="pointer-events-none fixed right-4 bottom-0 z-(--z-sticky) flex items-end gap-3"
      >
        <div ref={setWindowsSlot} className="flex items-end gap-3" />
        <div className="flex flex-col items-end gap-3 pb-4">
          <div
            ref={setBubblesSlot}
            role={layout.bubbles.length > 0 ? "group" : undefined}
            aria-label={layout.bubbles.length > 0 ? "Trò chuyện đã thu nhỏ" : undefined}
            className="flex flex-col items-end gap-3"
          />
          <DockLauncher totalUnread={totalUnread(state)} openKeys={openKeys} />
        </div>
        <p role="status" className="sr-only">
          {latestUnreadAnnouncement(state)}
        </p>
      </aside>
      {/* Dữ liệu từng cuộc trò chuyện nằm ngoài vùng `pointer-events-none` để hộp thoại bấm được. */}
      {state.entries.map((entry) => {
        const windowIndex = layout.windows.indexOf(entry);
        const order = windowIndex >= 0 ? windowIndex : layout.bubbles.indexOf(entry);
        const props = { entry, slots, order, hidden: entry.key === hiddenKey };
        return entry.kind === "feed" ? (
          <FeedDockConversation key={entry.key} {...props} />
        ) : (
          <SavedDockConversation key={entry.key} {...props} />
        );
      })}
    </>
  );
}
