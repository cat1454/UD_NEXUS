// Dữ liệu danh sách Tin nhắn (khung nổi và thanh trên): kênh 72 giờ từ Bảng tin (API-62) và kênh 7 ngày
// sau phiên ghép đội (API-53), kèm số chưa đọc và tin cuối (T-367).
import {
  describeConnectionTime,
  type FeedConnectionSummary,
} from "@/components/connections/connection-model";
import { describeTimeLeft, type TimeLeftSnapshot } from "@/components/drop/chat/chat-model";
import {
  SAVED_CONNECTIONS_URL,
  SAVED_SOURCE_LABEL,
  SAVED_TOTAL_MS,
  SAVED_WARNING_MS,
  type SavedChannelItem,
} from "@/components/drop/use-saved-channel";
import { requestPortalJson as api } from "@/lib/portal/api-client";

import type { ChannelLastMessage, ChannelUnreadInfo } from "./channel-unread";
import type { DockConversationRef } from "./dock-model";

type FeedListItem = FeedConnectionSummary & ChannelUnreadInfo;
type SavedListItem = SavedChannelItem & ChannelUnreadInfo;

interface ConnectionPage {
  readonly data: FeedListItem[];
}

export interface LauncherItem extends DockConversationRef {
  readonly source: string;
  readonly snapshot: TimeLeftSnapshot | null;
  readonly unreadCount: number;
  readonly lastMessage: ChannelLastMessage | null;
}

export interface LauncherData {
  readonly feed: readonly LauncherItem[];
  readonly saved: readonly LauncherItem[];
}

/** Gom kết quả API thành mục của danh sách: chỉ kênh còn nhắn được, hạn gần nhất lên trước. */
export function toLauncherItems(
  feed: readonly FeedListItem[],
  saved: readonly SavedListItem[],
  nowMs: number,
): LauncherData {
  const byExpiry = (a: LauncherItem, b: LauncherItem) =>
    (a.snapshot?.percent ?? 101) - (b.snapshot?.percent ?? 101);
  return {
    feed: feed
      .filter(
        (item) =>
          (item.status === "OPEN" || item.status === "REVEALED") &&
          !!item.expiresAt &&
          Date.parse(item.expiresAt) > nowMs,
      )
      .map((item) => ({
        kind: "feed" as const,
        id: item.connectionId,
        alias: item.peerAlias,
        source: "Bảng tin",
        snapshot: describeConnectionTime(item, nowMs).snapshot,
        unreadCount: item.unreadCount ?? 0,
        lastMessage: item.lastMessage ?? null,
      }))
      .sort(byExpiry),
    saved: saved
      .filter((item) => item.status === "OPEN")
      .map((item) => ({
        kind: "saved" as const,
        id: item.savedConnectionId,
        alias: item.peerAlias,
        source: SAVED_SOURCE_LABEL,
        snapshot: describeTimeLeft(item.expiresAt, SAVED_TOTAL_MS, nowMs, SAVED_WARNING_MS),
        unreadCount: item.unreadCount ?? 0,
        lastMessage: item.lastMessage ?? null,
      }))
      .sort(byExpiry),
  };
}

export async function loadLauncherData(): Promise<{ data?: LauncherData; error?: string }> {
  const [open, revealed, saved] = await Promise.all([
    api<ConnectionPage>("/api/v1/connections?box=OPEN&page=1&size=20"),
    api<ConnectionPage>("/api/v1/connections?box=REVEALED&page=1&size=20"),
    api<SavedListItem[]>(SAVED_CONNECTIONS_URL),
  ]);
  const failed = [open, revealed, saved].find((r) => !r.ok);
  if (failed && !failed.ok) return { error: failed.problem.message };
  if (!open.ok || !revealed.ok || !saved.ok) return { error: "Không tải được danh sách." };
  return {
    data: toLauncherItems([...open.data.data, ...revealed.data.data], saved.data, Date.now()),
  };
}
