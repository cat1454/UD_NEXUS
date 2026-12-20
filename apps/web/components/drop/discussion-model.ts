import type { DropRoomDetail } from "@ud-nexus/core";

export type DropMessageItem = DropRoomDetail["messages"][number];

export const DROP_MESSAGE_MAX_CODE_POINTS = 1000;
export const DROP_REPORT_REASONS = [
  { value: "HARASSMENT", label: "Quấy rối hoặc ngôn từ xúc phạm" },
  { value: "PERSONAL_INFO", label: "Cố tình tiết lộ thông tin cá nhân" },
  { value: "SPAM", label: "Tin rác hoặc lặp nội dung" },
  { value: "IDEA_THEFT", label: "Nghi ngờ sao chép ý tưởng" },
  { value: "INAPPROPRIATE", label: "Nội dung không phù hợp" },
  { value: "OTHER", label: "Lý do khác" },
] as const;

export function mergeDropMessage(
  messages: readonly DropMessageItem[],
  incoming: DropMessageItem,
): DropMessageItem[] {
  if (messages.some((m) => m.messageId === incoming.messageId)) {
    return [...messages];
  }
  return [...messages, incoming].sort(
    (a, b) =>
      Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.messageId.localeCompare(b.messageId),
  );
}

export function togglePinnedId(
  pinnedIds: readonly string[],
  messageId: string,
  pinned: boolean,
): string[] {
  const next = new Set(pinnedIds);
  if (pinned) next.add(messageId);
  else next.delete(messageId);
  return [...next];
}

export function roomRoleCopy(
  kind: DropRoomDetail["kind"],
  side: DropRoomDetail["me"]["side"],
): {
  readonly badge: string;
  readonly peerLabel: string;
  readonly introHeading: string;
} {
  if (kind === "ONE_ON_ONE") {
    return {
      badge: "Phòng 1 vs 1",
      peerLabel: "Bạn đang trao đổi với một sinh viên khác",
      introHeading: "Nhận định của người cùng phòng",
    };
  }
  if (side === "CANDIDATE") {
    return {
      badge: "Phòng Đội–ứng viên",
      peerLabel: "Bạn đang trao đổi với một đội",
      introHeading: "Giới thiệu đội",
    };
  }
  return {
    badge: "Phòng Đội–ứng viên",
    peerLabel: "Bạn đang trao đổi với một ứng viên",
    introHeading: "Nhận định của ứng viên",
  };
}

export function isTerminalRoomError(status: number): boolean {
  return status === 401 || status === 403 || status === 404;
}

export function formatChatTimeGmt7(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

export function roomStatusHeading(status: DropRoomDetail["status"]): string {
  switch (status) {
    case "CHOOSING":
      return "Đã chuyển sang pha lựa chọn cuối phiên";
    case "ENDED_EARLY":
      return "Phòng đã kết thúc sớm";
    case "CLOSED":
      return "Phòng đã đóng";
    default:
      return "Phòng thảo luận 8 phút";
  }
}
