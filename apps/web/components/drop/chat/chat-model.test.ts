import { describe, expect, it } from "vitest";

import {
  CHAT_REPORT_REASONS,
  describeTimeLeft,
  formatChatClock,
  formatDayLabel,
  formatShortDateTime,
  formatShortRemaining,
  groupMessagesByDay,
  initialsOf,
  isContinuation,
  isNearBottom,
  timeLeftLabel,
  vnDayKey,
  type ChatMessageView,
} from "./chat-model";

const HOUR = 3_600_000;

function message(id: string, createdAt: string, author = "Rái cá Kinh doanh"): ChatMessageView {
  return { id, text: `Tin ${id}`, author, isMine: false, createdAt };
}

describe("chat-model", () => {
  it("định dạng giờ HH:mm và ngày theo giờ Việt Nam, không kèm (GMT+7)", () => {
    expect(formatChatClock("2026-12-22T13:04:00.000Z")).toBe("20:04");
    expect(formatShortDateTime("2026-12-22T13:04:00.000Z")).toBe("20:04, 22/12");
    expect(formatShortDateTime(null)).toBe("");
    // 17:30 UTC ngày 22 là 00:30 ngày 23 ở Việt Nam.
    expect(vnDayKey("2026-12-22T17:30:00.000Z")).toBe("2026-12-23");
  });

  it("đặt nhãn Hôm nay, Hôm qua và ngày cụ thể cho dải ngày", () => {
    const now = Date.parse("2026-12-23T03:00:00.000Z");
    expect(formatDayLabel("2026-12-23", now)).toBe("Hôm nay");
    expect(formatDayLabel("2026-12-22", now)).toBe("Hôm qua");
    expect(formatDayLabel("2026-12-20", now)).toMatch(/20\/12/);
    expect(formatDayLabel("2025-12-20", now)).toContain("2025");
  });

  it("gom tin theo ngày Việt Nam và giữ thứ tự", () => {
    const now = Date.parse("2026-12-23T03:00:00.000Z");
    const groups = groupMessagesByDay(
      [
        message("1", "2026-12-22T14:14:00.000Z"),
        message("2", "2026-12-22T14:20:00.000Z"),
        message("3", "2026-12-23T01:02:00.000Z"),
      ],
      now,
    );
    expect(groups.map((g) => g.label)).toEqual(["Hôm qua", "Hôm nay"]);
    expect(groups[0]!.messages.map((m) => m.id)).toEqual(["1", "2"]);
  });

  it("gộp tin nối tiếp cùng người gửi trong 5 phút", () => {
    const first = message("1", "2026-12-22T13:00:00.000Z");
    expect(isContinuation(first, message("2", "2026-12-22T13:03:00.000Z"))).toBe(true);
    expect(isContinuation(first, message("2", "2026-12-22T13:07:00.000Z"))).toBe(false);
    expect(isContinuation(first, message("2", "2026-12-22T13:01:00.000Z", "Cú Công nghệ"))).toBe(
      false,
    );
    expect(isContinuation(undefined, first)).toBe(false);
  });

  it("chỉ tự cuộn khi người dùng đang ở gần cuối", () => {
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 400, scrollTop: 560 })).toBe(true);
    expect(isNearBottom({ scrollHeight: 1000, clientHeight: 400, scrollTop: 200 })).toBe(false);
  });

  it("lấy chữ cái đầu của bí danh", () => {
    expect(initialsOf("Cú Công nghệ")).toBe("CC");
    expect(initialsOf("Rái cá Kinh doanh")).toBe("RC");
    expect(initialsOf("Gió")).toBe("G");
    expect(initialsOf("  ")).toBe("?");
  });

  it("mô tả thời gian còn lại dạng ngắn kèm phần trăm và mức màu", () => {
    expect(formatShortRemaining(9.5 * HOUR)).toBe("còn 9 giờ");
    expect(formatShortRemaining(30 * HOUR)).toBe("còn 1 ngày 6 giờ");
    expect(formatShortRemaining(6 * 24 * HOUR + HOUR)).toBe("còn 6 ngày");
    expect(formatShortRemaining(20 * 60_000)).toBe("còn 20 phút");
    expect(formatShortRemaining(0)).toBe("đã hết hạn");

    const now = Date.parse("2026-12-22T00:00:00.000Z");
    const open = describeTimeLeft(new Date(now + 36 * HOUR).toISOString(), 72 * HOUR, now);
    expect(open).toEqual({ text: "còn 1 ngày 12 giờ", percent: 50, tone: "normal" });
    expect(describeTimeLeft(new Date(now + 9 * HOUR).toISOString(), 72 * HOUR, now)?.tone).toBe(
      "warning",
    );
    // Đồng hồ không chuyển đỏ: phút cuối vẫn là màu cảnh báo.
    expect(describeTimeLeft(new Date(now + 30 * 60_000).toISOString(), 72 * HOUR, now)?.tone).toBe(
      "warning",
    );
    expect(timeLeftLabel({ text: "còn 9 giờ", percent: 12, tone: "normal" })).toBe("Còn 9 giờ");
    expect(timeLeftLabel({ text: "đã hết hạn", percent: 0, tone: "expired" })).toBe("Đã hết hạn");
    expect(describeTimeLeft(new Date(now - 1).toISOString(), 72 * HOUR, now)?.tone).toBe("expired");
    expect(describeTimeLeft(null, 72 * HOUR, now)).toBeNull();
    expect(describeTimeLeft("không hợp lệ", 72 * HOUR, now)).toBeNull();
  });

  it("chỉ có một danh sách lý do báo cáo dùng chung", () => {
    expect(CHAT_REPORT_REASONS.map((r) => r.value)).toEqual([
      "HARASSMENT",
      "PERSONAL_INFO",
      "SPAM",
      "IDEA_THEFT",
      "INAPPROPRIATE",
      "OTHER",
    ]);
  });
});
