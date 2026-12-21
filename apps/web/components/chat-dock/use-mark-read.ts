"use client";
// Đánh dấu đã đọc (API-175 kênh Bảng tin, API-176 kênh 7 ngày, T-367): khi kênh đang hiện trên màn hình
// (trang đầy đủ, hoặc khung nổi không thu nhỏ) và tab đang được xem, dời mốc tới tin mới nhất. Mỗi tin
// chỉ gửi một lần; tab khác của mình nhận WS-22 và về 0.
import { useEffect, useRef } from "react";

import { requestPortalJson as api } from "@/lib/portal/api-client";

import { refreshChannelUnread } from "./use-channel-unread";

export function useMarkChannelRead(
  /** Đường dẫn kênh, vd. `/api/v1/connections/{id}`; `null` khi chưa đọc được tin. */
  channelPath: string | null,
  latestMessageId: string | undefined,
  isActive: boolean,
): void {
  const sentRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (channelPath === null || latestMessageId === undefined || !isActive) return undefined;
    const path = channelPath;
    const messageId = latestMessageId;
    function mark() {
      if (document.visibilityState !== "visible") return;
      const key = `${path}#${messageId}`;
      if (sentRef.current === key) return;
      sentRef.current = key;
      void api<null>(`${path}/read`, { method: "PUT", body: { messageId } }).then((result) => {
        if (result.ok) refreshChannelUnread();
        // Lỗi (mạng, kênh vừa đóng): lần sau có tin mới hoặc tab hiện lại sẽ thử lại.
        else if (sentRef.current === key) sentRef.current = undefined;
      });
    }
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [channelPath, latestMessageId, isActive]);
}
