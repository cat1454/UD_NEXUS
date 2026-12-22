import { describe, expect, it } from "vitest";

import { lastMessageLine, sumUnread } from "./channel-unread";
import { toLauncherItems } from "./launcher-data";

describe("channel unread (T-367)", () => {
  it("thêm tiền tố Bạn: cho tin của mình và trả null khi chưa có tin", () => {
    const sentAt = "2026-12-21T05:00:00.000Z";
    expect(lastMessageLine({ preview: "Mai họp", sentAt, isMine: true })).toBe("Bạn: Mai họp");
    expect(lastMessageLine({ preview: "Mai họp", sentAt, isMine: false })).toBe("Mai họp");
    expect(lastMessageLine(null)).toBeNull();
  });

  it("cộng số chưa đọc và mặc định 0 khi API cũ chưa trả trường", () => {
    const now = Date.parse("2026-12-21T00:00:00Z");
    const expiresAt = new Date(now + 10 * 3_600_000).toISOString();
    const base = {
      postId: "p",
      requestExpiresAt: expiresAt,
      choiceDeadlineAt: null,
      myRevealChoice: false,
      status: "OPEN" as const,
      expiresAt,
    };
    const data = toLauncherItems(
      [
        {
          ...base,
          connectionId: "a",
          peerAlias: "Gió",
          unreadCount: 3,
          lastMessage: { preview: "Chào", sentAt: expiresAt, isMine: false },
        },
        { ...base, connectionId: "b", peerAlias: "Mây" },
      ],
      [
        {
          savedConnectionId: "s",
          peerAlias: "Mưa",
          status: "OPEN",
          expiresAt,
          unreadCount: 2,
          lastMessage: null,
        },
      ],
      now,
    );
    expect(data.feed.find((i) => i.id === "a")).toMatchObject({
      unreadCount: 3,
      lastMessage: { preview: "Chào" },
    });
    expect(data.feed.find((i) => i.id === "b")).toMatchObject({
      unreadCount: 0,
      lastMessage: null,
    });
    expect(sumUnread([...data.feed, ...data.saved])).toBe(5);
  });
});
