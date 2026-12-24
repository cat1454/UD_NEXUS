import { describeTimeLeft, type TimeLeftSnapshot } from "@/components/drop/chat/chat-model";

export type FeedConnectionStatus =
  "REQUESTED" | "REQUEST_EXPIRED" | "OPEN" | "EXPIRED" | "CLOSED" | "REVEALED";

export type FeedConnectionBox = "OPEN" | "INCOMING" | "OUTGOING" | "EXPIRED" | "REVEALED";

export interface FeedPeerIdentity {
  readonly userId: string;
  readonly displayName: string;
  readonly university: string | null;
  readonly contactEmail: string;
}

export interface FeedConnectionSummary {
  readonly connectionId: string;
  readonly postId: string;
  readonly peerAlias: string;
  readonly status: FeedConnectionStatus;
  readonly requestExpiresAt: string;
  readonly expiresAt: string | null;
  readonly choiceDeadlineAt: string | null;
  readonly myRevealChoice: boolean;
}

export interface FeedConnectionDetail extends FeedConnectionSummary {
  readonly revealed: boolean;
  readonly peerIdentity?: FeedPeerIdentity;
  readonly serverTime: string;
}

export interface FeedMessageItem {
  readonly messageId: string;
  readonly alias: string;
  readonly text: string;
  readonly createdAt: string;
  readonly isMine: boolean;
}

export interface FeedContactItem extends FeedPeerIdentity {
  readonly source: "FEED" | "DROP";
  readonly connectedAt: string;
}

export const FEED_MESSAGE_MAX_LENGTH = 1000;
export const FEED_REMINDER_HOURS = 12;

export const FEED_BOX_LABELS: Record<FeedConnectionBox, string> = {
  OPEN: "Đang trò chuyện",
  INCOMING: "Yêu cầu đến",
  OUTGOING: "Đã gửi",
  EXPIRED: "Chờ chọn danh tính",
  REVEALED: "Đã xem danh tính",
};

export const FEED_STATUS_LABELS: Record<FeedConnectionStatus, string> = {
  REQUESTED: "Đang chờ chấp nhận",
  REQUEST_EXPIRED: "Yêu cầu đã hết hạn",
  OPEN: "Đang mở (72 giờ)",
  EXPIRED: "Đã hết 72 giờ (chỉ đọc)",
  CLOSED: "Đã đóng",
  REVEALED: "Đã xem danh tính",
};

/** Mã trạng thái chung (status.ts) quyết định màu huy hiệu: đã định danh xanh lá, đang chờ vàng. */
export function feedBadgeStatus(status: FeedConnectionStatus): string {
  if (status === "REVEALED") return "APPROVED";
  if (status === "REQUESTED") return "PENDING";
  if (status === "REQUEST_EXPIRED") return "EXPIRED";
  return status;
}

export function computeServerOffsetMs(serverTimeIso: string, clientNowMs: number): number {
  const serverMs = Date.parse(serverTimeIso);
  if (Number.isNaN(serverMs)) return 0;
  return serverMs - clientNowMs;
}

export function formatRemainingText(remainingMs: number): string {
  if (remainingMs <= 0) return "Đã hết hạn";
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `Còn ${days} ngày ${hours} giờ`;
  if (hours > 0) return `Còn ${hours} giờ ${minutes} phút`;
  return `Còn ${minutes} phút`;
}

export interface FeedClockSnapshot {
  readonly label: string;
  readonly remainingText: string;
  readonly spokenText: string;
  readonly showReminder12h: boolean;
  readonly isExpired: boolean;
}

export function describeFeedChannelClock(
  detail: Pick<
    FeedConnectionDetail,
    "status" | "expiresAt" | "choiceDeadlineAt" | "requestExpiresAt"
  >,
  serverOffsetMs: number,
  clientNowMs: number,
): FeedClockSnapshot {
  const serverNowMs = clientNowMs + serverOffsetMs;

  if (detail.status === "REQUESTED") {
    const remainingMs = Date.parse(detail.requestExpiresAt) - serverNowMs;
    const text = formatRemainingText(remainingMs);
    return {
      label: "Hạn phản hồi yêu cầu",
      remainingText: text,
      spokenText: `Hạn phản hồi yêu cầu kết nối: ${text}.`,
      showReminder12h: false,
      isExpired: remainingMs <= 0,
    };
  }

  if (detail.status === "OPEN" && detail.expiresAt) {
    const remainingMs = Date.parse(detail.expiresAt) - serverNowMs;
    const hoursLeft = remainingMs / 3_600_000;
    const text = formatRemainingText(remainingMs);
    return {
      label: "Thời gian kênh trao đổi (72 giờ)",
      remainingText: text,
      spokenText: `Thời gian kênh trao đổi: ${text}.`,
      showReminder12h: remainingMs > 0 && hoursLeft <= FEED_REMINDER_HOURS,
      isExpired: remainingMs <= 0,
    };
  }

  if (detail.status === "EXPIRED" && detail.choiceDeadlineAt) {
    const remainingMs = Date.parse(detail.choiceDeadlineAt) - serverNowMs;
    const text = formatRemainingText(remainingMs);
    return {
      label: "Hạn chọn Xem danh tính (24 giờ)",
      remainingText: text,
      spokenText: `Kênh đã hết 72 giờ. Hạn chọn Xem danh tính: ${text}.`,
      showReminder12h: remainingMs > 0,
      isExpired: remainingMs <= 0,
    };
  }

  if (detail.status === "REVEALED") {
    if (detail.expiresAt && Date.parse(detail.expiresAt) > serverNowMs) {
      const remainingMs = Date.parse(detail.expiresAt) - serverNowMs;
      const text = formatRemainingText(remainingMs);
      return {
        label: "Đã xem danh tính",
        remainingText: text,
        spokenText: `Hai bạn đã xem danh tính. Thời gian nhắn tin trong kênh: ${text}.`,
        showReminder12h: false,
        isExpired: false,
      };
    }
    return {
      label: "Đã xem danh tính",
      remainingText: "Đã hết 72 giờ (chỉ đọc)",
      spokenText: "Hai bạn đã xem danh tính. Kênh đã hết 72 giờ và chuyển sang chế độ chỉ đọc.",
      showReminder12h: false,
      isExpired: true,
    };
  }

  return {
    label: "Trạng thái kênh",
    remainingText: FEED_STATUS_LABELS[detail.status],
    spokenText: FEED_STATUS_LABELS[detail.status],
    showReminder12h: false,
    isExpired: true,
  };
}

export function canSendFeedMessage(
  status: FeedConnectionStatus,
  expiresAt: string | null,
  serverNowMs: number,
): boolean {
  if (status !== "OPEN" && status !== "REVEALED") return false;
  if (!expiresAt) return false;
  return Date.parse(expiresAt) > serverNowMs;
}

export function canChangeRevealChoice(
  status: FeedConnectionStatus,
  choiceDeadlineAt: string | null,
  serverNowMs: number,
): boolean {
  if (status !== "OPEN" && status !== "EXPIRED") return false;
  if (!choiceDeadlineAt) return false;
  return Date.parse(choiceDeadlineAt) > serverNowMs;
}

export function mergeFeedMessages(
  existing: readonly FeedMessageItem[],
  incoming: readonly FeedMessageItem[],
): FeedMessageItem[] {
  const byId = new Map<string, FeedMessageItem>();
  for (const item of existing) byId.set(item.messageId, item);
  for (const item of incoming) byId.set(item.messageId, item);
  return [...byId.values()].sort(
    (a, b) =>
      Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.messageId.localeCompare(b.messageId),
  );
}

export function formatFeedDateTimeGmt7(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return (
    new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(date) + " (GMT+7)"
  );
}

const HOUR_MS = 3_600_000;
export const FEED_REQUEST_TOTAL_MS = 72 * HOUR_MS;
export const FEED_CHANNEL_TOTAL_MS = 72 * HOUR_MS;
export const FEED_REVEAL_WINDOW_MS = 24 * HOUR_MS;

export type ConnectionsTab = FeedConnectionBox | "CONTACTS";

export const CONNECTIONS_TABS: readonly ConnectionsTab[] = [
  "OPEN",
  "INCOMING",
  "OUTGOING",
  "EXPIRED",
  "REVEALED",
  "CONTACTS",
];

export const CONNECTIONS_TAB_LABELS: Record<ConnectionsTab, string> = {
  ...FEED_BOX_LABELS,
  CONTACTS: "Danh bạ",
};

/** Giá trị `?tab=` trên URL (chữ thường); giá trị lạ quay về tab Đang trò chuyện. */
export function parseConnectionsTab(value: string | null | undefined): ConnectionsTab {
  const upper = (value ?? "").toUpperCase();
  return (CONNECTIONS_TABS as readonly string[]).includes(upper)
    ? (upper as ConnectionsTab)
    : "OPEN";
}

export function connectionsTabParam(tab: ConnectionsTab): string {
  return tab.toLowerCase();
}

export interface ConnectionTimeLine {
  readonly snapshot: TimeLeftSnapshot | null;
  /** Chữ thay thế khi không còn hạn để đếm. */
  readonly fallback: string;
}

function withSuffix(snapshot: TimeLeftSnapshot | null, suffix: string): TimeLeftSnapshot | null {
  if (!snapshot || snapshot.tone === "expired") return snapshot;
  return { ...snapshot, text: `${snapshot.text} ${suffix}` };
}

/** Dòng "Bảng tin · còn 9 giờ" của một mục trong danh sách kết nối, theo trạng thái của mục. */
export function describeConnectionTime(
  item: Pick<
    FeedConnectionSummary,
    "status" | "requestExpiresAt" | "expiresAt" | "choiceDeadlineAt"
  >,
  nowMs: number,
  box?: FeedConnectionBox,
): ConnectionTimeLine {
  if (item.status === "REQUESTED") {
    const snapshot = describeTimeLeft(item.requestExpiresAt, FEED_REQUEST_TOTAL_MS, nowMs);
    return {
      snapshot: withSuffix(snapshot, box === "OUTGOING" ? "để bạn ấy trả lời" : "để trả lời"),
      fallback: "yêu cầu đã hết hạn",
    };
  }
  if (item.status === "OPEN") {
    return {
      snapshot: describeTimeLeft(item.expiresAt, FEED_CHANNEL_TOTAL_MS, nowMs),
      fallback: "đang mở",
    };
  }
  if (item.status === "EXPIRED") {
    return {
      snapshot: withSuffix(
        describeTimeLeft(item.choiceDeadlineAt, FEED_REVEAL_WINDOW_MS, nowMs, 6 * HOUR_MS),
        "để chọn xem danh tính",
      ),
      fallback: "hết 72 giờ, chỉ đọc",
    };
  }
  if (item.status === "REVEALED") {
    const snapshot = describeTimeLeft(item.expiresAt, FEED_CHANNEL_TOTAL_MS, nowMs);
    return {
      snapshot: snapshot && snapshot.tone !== "expired" ? snapshot : null,
      fallback: "đã xem danh tính",
    };
  }
  return { snapshot: null, fallback: FEED_STATUS_LABELS[item.status].toLocaleLowerCase("vi-VN") };
}
