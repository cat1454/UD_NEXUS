import type { DropRoomDetail } from "@ud-nexus/core";

export type DropMessageItem = DropRoomDetail["messages"][number];

export const DROP_MESSAGE_MAX_CODE_POINTS = 1000;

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

/** Nhãn ngắn của loại phòng cho thanh trên. */
export function roomKindLabel(kind: DropRoomDetail["kind"]): string {
  return kind === "ONE_ON_ONE" ? "1 với 1" : "Đội và ứng viên";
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
