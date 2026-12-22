import { describe, expect, it } from "vitest";

import {
  CONNECTIONS_TAB_LABELS,
  canChangeRevealChoice,
  connectionsTabParam,
  describeConnectionTime,
  parseConnectionsTab,
  canSendFeedMessage,
  computeServerOffsetMs,
  describeFeedChannelClock,
  mergeFeedMessages,
  type FeedMessageItem,
} from "./connection-model";

const HOUR = 3_600_000;

describe("connection-model", () => {
  it("tính nhắc 12 giờ cho kênh OPEN và đếm ngược 24 giờ cho kênh EXPIRED", () => {
    const baseMs = Date.parse("2026-12-22T10:00:00.000Z");
    const serverTime = new Date(baseMs).toISOString();
    const offset = computeServerOffsetMs(serverTime, baseMs + 10_000);
    expect(offset).toBe(-10_000);

    const openNormal = describeFeedChannelClock(
      {
        status: "OPEN",
        requestExpiresAt: serverTime,
        expiresAt: new Date(baseMs + 50 * HOUR).toISOString(),
        choiceDeadlineAt: new Date(baseMs + 74 * HOUR).toISOString(),
      },
      offset,
      baseMs + 10_000,
    );
    expect(openNormal.showReminder12h).toBe(false);
    expect(openNormal.remainingText).toBe("Còn 2 ngày 2 giờ");

    const openRemind = describeFeedChannelClock(
      {
        status: "OPEN",
        requestExpiresAt: serverTime,
        expiresAt: new Date(baseMs + 11 * HOUR).toISOString(),
        choiceDeadlineAt: new Date(baseMs + 35 * HOUR).toISOString(),
      },
      0,
      baseMs,
    );
    expect(openRemind.showReminder12h).toBe(true);
    expect(openRemind.remainingText).toBe("Còn 11 giờ 0 phút");

    const expiredChoosing = describeFeedChannelClock(
      {
        status: "EXPIRED",
        requestExpiresAt: serverTime,
        expiresAt: new Date(baseMs - HOUR).toISOString(),
        choiceDeadlineAt: new Date(baseMs + 18 * HOUR).toISOString(),
      },
      0,
      baseMs,
    );
    expect(expiredChoosing.label).toContain("24 giờ");
    expect(expiredChoosing.remainingText).toBe("Còn 18 giờ 0 phút");
  });

  it("kiểm tra quyền gửi tin và quyền chọn Xem danh tính", () => {
    const nowMs = Date.parse("2026-12-22T10:00:00.000Z");
    const future = new Date(nowMs + HOUR).toISOString();
    const past = new Date(nowMs - HOUR).toISOString();

    expect(canSendFeedMessage("OPEN", future, nowMs)).toBe(true);
    expect(canSendFeedMessage("REVEALED", future, nowMs)).toBe(true);
    expect(canSendFeedMessage("OPEN", past, nowMs)).toBe(false);
    expect(canSendFeedMessage("EXPIRED", future, nowMs)).toBe(false);
    expect(canSendFeedMessage("CLOSED", future, nowMs)).toBe(false);

    expect(canChangeRevealChoice("OPEN", future, nowMs)).toBe(true);
    expect(canChangeRevealChoice("EXPIRED", future, nowMs)).toBe(true);
    expect(canChangeRevealChoice("EXPIRED", past, nowMs)).toBe(false);
    expect(canChangeRevealChoice("REVEALED", future, nowMs)).toBe(false);
    expect(canChangeRevealChoice("CLOSED", future, nowMs)).toBe(false);
  });

  it("gộp tin nhắn chống trùng theo messageId và sắp theo thời gian tăng dần", () => {
    const m1: FeedMessageItem = {
      messageId: "00000000-0000-4000-8000-000000000001",
      alias: "Mèo Kinh doanh",
      text: "Tin đầu",
      createdAt: "2026-12-22T10:01:00.000Z",
      isMine: false,
    };
    const m2: FeedMessageItem = {
      messageId: "00000000-0000-4000-8000-000000000002",
      alias: "Rái cá Dữ liệu",
      text: "Tin hai",
      createdAt: "2026-12-22T10:02:00.000Z",
      isMine: true,
    };
    const merged = mergeFeedMessages([m2], [m1, m2]);
    expect(merged.map((m) => m.messageId)).toEqual([m1.messageId, m2.messageId]);
  });

  it("đọc tab từ URL, giá trị lạ quay về Đang trò chuyện", () => {
    expect(parseConnectionsTab("incoming")).toBe("INCOMING");
    expect(parseConnectionsTab("contacts")).toBe("CONTACTS");
    expect(parseConnectionsTab("khong-co")).toBe("OPEN");
    expect(parseConnectionsTab(null)).toBe("OPEN");
    expect(connectionsTabParam("REVEALED")).toBe("revealed");
    expect(CONNECTIONS_TAB_LABELS.CONTACTS).toBe("Danh bạ");
    expect(CONNECTIONS_TAB_LABELS.INCOMING).toBe("Yêu cầu đến");
  });

  it("mô tả nguồn và thời gian còn lại của từng mục theo trạng thái", () => {
    const now = Date.parse("2026-12-22T00:00:00.000Z");
    const at = (hours: number) => new Date(now + hours * HOUR).toISOString();
    const open = describeConnectionTime(
      { status: "OPEN", requestExpiresAt: at(-10), expiresAt: at(9), choiceDeadlineAt: at(33) },
      now,
    );
    expect(open.snapshot).toMatchObject({ text: "còn 9 giờ", tone: "warning" });
    const incoming = describeConnectionTime(
      { status: "REQUESTED", requestExpiresAt: at(20), expiresAt: null, choiceDeadlineAt: null },
      now,
      "INCOMING",
    );
    expect(incoming.snapshot?.text).toBe("còn 20 giờ để trả lời");
    const expired = describeConnectionTime(
      { status: "EXPIRED", requestExpiresAt: at(-80), expiresAt: at(-3), choiceDeadlineAt: at(21) },
      now,
    );
    expect(expired.snapshot?.text).toBe("còn 21 giờ để chọn xem danh tính");
    const closed = describeConnectionTime(
      { status: "CLOSED", requestExpiresAt: at(-80), expiresAt: at(-3), choiceDeadlineAt: null },
      now,
    );
    expect(closed).toEqual({ snapshot: null, fallback: "đã đóng" });
    // Dữ liệu thiếu mốc giờ vẫn hiển thị được, không ném lỗi.
    const partial = describeConnectionTime(
      {
        status: "OPEN",
        requestExpiresAt: undefined as unknown as string,
        expiresAt: null,
        choiceDeadlineAt: null,
      },
      now,
    );
    expect(partial).toEqual({ snapshot: null, fallback: "đang mở" });
  });
});
