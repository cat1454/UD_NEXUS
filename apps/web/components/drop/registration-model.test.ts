import { describe, expect, it } from "vitest";

import {
  DROP_COLLECTING_MS,
  dropCountdownTarget,
  dropSessionBadgeStatus,
  evaluateDraftFilter,
  formatDropTimeGmt7,
  isUnmatchedAfterMatching,
  visibleDropSessions,
  type DropSessionSummary,
} from "./registration-model";

const PROMPT = "Làm sao giảm ùn tắc giờ tan học quanh các trường ở Đà Nẵng?";
const VALID_STATEMENT =
  "Mình đề xuất lệch giờ tan học 15 phút giữa các trường gần nhau kết hợp bản đồ báo mật độ phụ huynh theo thời gian thực.";

describe("registration-model", () => {
  it("chuẩn hóa khoảng trắng và đếm theo code point đúng ngưỡng 40–250", () => {
    const short = evaluateDraftFilter("   Ngắn quá   thôi   ", PROMPT, null);
    expect(short.normalized).toBe("Ngắn quá thôi");
    expect(short.count).toBe(13);
    expect(short.tooLong).toBe(false);
    expect(short.reasons).toContain("TOO_SHORT");

    const exact40 = "a b c d e f g h i j k l m n o p q r s tu";
    expect(Array.from(exact40).length).toBe(40);
    expect(evaluateDraftFilter(exact40, PROMPT, null).reasons).not.toContain("TOO_SHORT");

    const over250 = VALID_STATEMENT + " ".repeat(1) + "ý ".repeat(80);
    const over = evaluateDraftFilter(over250, PROMPT, null);
    expect(over.count).toBeGreaterThan(250);
    expect(over.tooLong).toBe(true);
    expect(over.clientStatus).toBe("REJECTED");
  });

  it("phát hiện lý do lọc tức thời và ghép DUPLICATE từ máy chủ khi trùng văn bản đã lưu", () => {
    const pii = evaluateDraftFilter(
      "Liên hệ mình qua số 0905123456 để cùng bàn ý tưởng giải pháp giao thông thông minh.",
      PROMPT,
      null,
    );
    expect(pii.reasons).toContain("PERSONAL_INFO");

    const copied = evaluateDraftFilter(PROMPT, PROMPT, null);
    expect(copied.reasons).toContain("COPIED_PROMPT");

    const base = evaluateDraftFilter(VALID_STATEMENT, PROMPT, null);
    expect(base.reasons).toEqual([]);
    expect(base.clientStatus).toBe("ACCEPTED");

    const withServerDup = evaluateDraftFilter(VALID_STATEMENT, PROMPT, {
      statement: base.normalized,
      filterReasons: ["DUPLICATE"],
    });
    expect(withServerDup.reasons).toEqual(["DUPLICATE"]);
    expect(withServerDup.clientStatus).toBe("REJECTED");

    const editedAfterDup = evaluateDraftFilter(
      VALID_STATEMENT + " Có thêm cảnh báo qua loa cổng trường.",
      PROMPT,
      {
        statement: base.normalized,
        filterReasons: ["DUPLICATE"],
      },
    );
    expect(editedAfterDup.reasons).toEqual([]);
  });

  it("tính mốc đếm ngược cho SCHEDULED và COLLECTING", () => {
    const start = "2026-12-22T13:00:00.000Z";
    expect(dropCountdownTarget("SCHEDULED", start)?.deadlineIso).toBe(start);
    expect(dropCountdownTarget("COLLECTING", start)?.deadlineIso).toBe(
      new Date(Date.parse(start) + DROP_COLLECTING_MS).toISOString(),
    );
    expect(dropCountdownTarget("POSTPONED", start)).toBeNull();
  });

  it("định dạng lịch theo GMT+7", () => {
    const formatted = formatDropTimeGmt7("2026-12-22T13:00:00.000Z");
    expect(formatted).toContain("20:00");
    expect(formatted).toContain("GMT+7");
  });

  it("giữ phiên thử truyền vào, ưu tiên lọc trạng thái hợp lệ và nhận biết không có phòng", () => {
    const trial: DropSessionSummary = {
      sessionId: "00000000-0000-4000-8000-000000000001",
      competitionId: "00000000-0000-4000-8000-000000000010",
      startsAt: "2026-12-22T12:00:00.000Z",
      status: "COLLECTING",
      isTrial: true,
      prompt: PROMPT,
      myRegistration: null,
    };
    const closedWithoutReg: DropSessionSummary = {
      ...trial,
      sessionId: "00000000-0000-4000-8000-000000000002",
      startsAt: "2026-12-22T14:00:00.000Z",
      status: "CLOSED",
      isTrial: false,
    };
    const postponed: DropSessionSummary = {
      ...trial,
      sessionId: "00000000-0000-4000-8000-000000000003",
      startsAt: "2026-12-22T15:00:00.000Z",
      status: "POSTPONED",
      isTrial: false,
    };
    const list = visibleDropSessions([closedWithoutReg, postponed], trial);
    expect(list.map((s) => s.sessionId)).toEqual([trial.sessionId, postponed.sessionId]);
    expect(isUnmatchedAfterMatching({ roomId: null, sessionStatus: "DISCUSSING" })).toBe(true);
    expect(isUnmatchedAfterMatching({ roomId: null, sessionStatus: "CLOSED" })).toBe(true);
    expect(isUnmatchedAfterMatching({ roomId: "room-1", sessionStatus: "DISCUSSING" })).toBe(false);
    expect(isUnmatchedAfterMatching({ roomId: null, sessionStatus: "MATCHING" })).toBe(false);
  });
});

describe("dropSessionBadgeStatus", () => {
  it("chọn màu huy hiệu theo việc cần làm, không dùng xanh primary", () => {
    expect(dropSessionBadgeStatus("COLLECTING")).toBe("PENDING");
    expect(dropSessionBadgeStatus("SCHEDULED")).toBe("UPCOMING");
    expect(dropSessionBadgeStatus("DISCUSSING")).toBe("OPEN");
    expect(dropSessionBadgeStatus("CLOSED")).toBe("CLOSED");
    expect(dropSessionBadgeStatus("KHONG_RO")).toBe("CLOSED");
  });
});
