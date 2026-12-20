import { describe, expect, it } from "vitest";

import {
  isTerminalRoomError,
  mergeDropMessage,
  roomRoleCopy,
  togglePinnedId,
  type DropMessageItem,
} from "./discussion-model";

describe("discussion-model", () => {
  it("chống trùng tin nhắn theo messageId và giữ thứ tự thời gian", () => {
    const first: DropMessageItem = {
      messageId: "00000000-0000-4000-8000-000000000001",
      alias: "Cú Công nghệ",
      kind: "USER",
      text: "Tin 1",
      createdAt: "2026-12-22T13:02:10.000Z",
    };
    const second: DropMessageItem = {
      messageId: "00000000-0000-4000-8000-000000000002",
      alias: "Hệ thống",
      kind: "SYSTEM_PROMPT",
      text: "Gợi mở 90 giây",
      createdAt: "2026-12-22T13:03:40.000Z",
    };
    const list1 = mergeDropMessage([second], first);
    expect(list1.map((m) => m.messageId)).toEqual([first.messageId, second.messageId]);
    const list2 = mergeDropMessage(list1, first);
    expect(list2).toHaveLength(2);
  });

  it("cập nhật danh sách ghim không trùng lặp", () => {
    expect(togglePinnedId(["a"], "b", true)).toEqual(["a", "b"]);
    expect(togglePinnedId(["a", "b"], "a", true)).toEqual(["a", "b"]);
    expect(togglePinnedId(["a", "b"], "a", false)).toEqual(["b"]);
  });

  it("phân biệt nhãn phòng 1-1 và Đội–ứng viên theo vai trò", () => {
    expect(roomRoleCopy("ONE_ON_ONE", "SOLO").peerLabel).toContain("sinh viên");
    const candidate = roomRoleCopy("TEAM_CANDIDATE", "CANDIDATE");
    expect(candidate.peerLabel).toBe("Bạn đang trao đổi với một đội");
    expect(candidate.introHeading).toBe("Giới thiệu đội");
    const team = roomRoleCopy("TEAM_CANDIDATE", "TEAM");
    expect(team.peerLabel).toBe("Bạn đang trao đổi với một ứng viên");
    expect(team.introHeading).toBe("Nhận định của ứng viên");
  });

  it("nhận biết mã lỗi kết thúc truy cập phòng", () => {
    expect(isTerminalRoomError(401)).toBe(true);
    expect(isTerminalRoomError(403)).toBe(true);
    expect(isTerminalRoomError(404)).toBe(true);
    expect(isTerminalRoomError(500)).toBe(false);
    expect(isTerminalRoomError(429)).toBe(false);
  });
});
