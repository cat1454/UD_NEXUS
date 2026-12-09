import { describe, expect, it } from "vitest";

import {
  SESSION_TOUCH_INTERVAL_MS,
  initialSessionTimes,
  renewSessionExpiry,
  sessionScopeOf,
  sessionState,
  type SessionTimesSnapshot,
} from "./session-policy";

const NOW = new Date("2026-12-09T03:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const at = (ms: number) => new Date(NOW.getTime() + ms);

describe("initialSessionTimes (D01)", () => {
  it.each(["ADMIN", "STAFF"])("%s: 30 phút không hoạt động, trần 12 giờ", (role) => {
    expect(initialSessionTimes(role, NOW)).toEqual({
      idleTimeoutMinutes: 30,
      expiresAt: at(30 * MINUTE),
      absoluteExpiresAt: at(12 * HOUR),
    });
  });

  it("STUDENT: trượt 7 ngày, trần 30 ngày", () => {
    expect(initialSessionTimes("STUDENT", NOW)).toEqual({
      idleTimeoutMinutes: null,
      expiresAt: at(7 * DAY),
      absoluteExpiresAt: at(30 * DAY),
    });
  });

  it("vai trò lạ dùng mức của sinh viên (không nới hơn)", () => {
    expect(initialSessionTimes("UNKNOWN", NOW).idleTimeoutMinutes).toBeNull();
  });
});

describe("sessionState", () => {
  const times: SessionTimesSnapshot = {
    expiresAt: at(30 * MINUTE),
    absoluteExpiresAt: at(12 * HOUR),
    revokedAt: null,
  };

  it("còn hạn trả ACTIVE", () => {
    expect(sessionState(times, NOW)).toBe("ACTIVE");
  });

  it("đúng mốc expiresAt là hết hạn (ca biên)", () => {
    expect(sessionState(times, at(30 * MINUTE))).toBe("EXPIRED");
  });

  it("qua trần tuyệt đối là hết hạn dù expiresAt bị ghi sai về sau", () => {
    expect(sessionState({ ...times, expiresAt: at(13 * HOUR) }, at(12 * HOUR))).toBe("EXPIRED");
  });

  it("đã thu hồi thì REVOKED kể cả khi còn hạn", () => {
    expect(sessionState({ ...times, revokedAt: NOW }, NOW)).toBe("REVOKED");
  });
});

describe("renewSessionExpiry (gia hạn trượt)", () => {
  it("Admin hoạt động ở phút 29: dời hạn nhàn rỗi thêm 30 phút từ lúc đó", () => {
    const now = at(29 * MINUTE);
    const renewal = renewSessionExpiry(
      {
        idleTimeoutMinutes: 30,
        lastSeenAt: NOW,
        expiresAt: at(30 * MINUTE),
        absoluteExpiresAt: at(12 * HOUR),
      },
      now,
    );
    expect(renewal).toEqual({ expiresAt: at(59 * MINUTE), lastSeenAt: now });
  });

  it("sinh viên: dời hạn trượt 7 ngày", () => {
    const now = at(2 * DAY);
    const renewal = renewSessionExpiry(
      {
        idleTimeoutMinutes: null,
        lastSeenAt: NOW,
        expiresAt: at(7 * DAY),
        absoluteExpiresAt: at(30 * DAY),
      },
      now,
    );
    expect(renewal?.expiresAt).toEqual(at(9 * DAY));
  });

  it("không vượt trần tuyệt đối", () => {
    const now = at(11 * HOUR + 50 * MINUTE);
    const renewal = renewSessionExpiry(
      {
        idleTimeoutMinutes: 30,
        lastSeenAt: NOW,
        expiresAt: at(30 * MINUTE),
        absoluteExpiresAt: at(12 * HOUR),
      },
      now,
    );
    expect(renewal?.expiresAt).toEqual(at(12 * HOUR));
  });

  it("không rút ngắn hạn đã cấp (vd. phiên tạo khi cửa sổ còn dài hơn)", () => {
    const now = at(10 * MINUTE);
    const renewal = renewSessionExpiry(
      {
        idleTimeoutMinutes: 30,
        lastSeenAt: NOW,
        expiresAt: at(2 * HOUR),
        absoluteExpiresAt: at(12 * HOUR),
      },
      now,
    );
    expect(renewal?.expiresAt).toEqual(at(2 * HOUR));
  });

  it("vừa gia hạn trong vòng 60 giây thì không ghi lại CSDL", () => {
    const renewal = renewSessionExpiry(
      {
        idleTimeoutMinutes: 30,
        lastSeenAt: NOW,
        expiresAt: at(30 * MINUTE),
        absoluteExpiresAt: at(12 * HOUR),
      },
      new Date(NOW.getTime() + SESSION_TOUCH_INTERVAL_MS - 1),
    );
    expect(renewal).toBeNull();
  });
});

describe("sessionScopeOf (QT1)", () => {
  it("SUSPENDED chỉ nhận phiên hạn chế để khiếu nại", () => {
    expect(sessionScopeOf("SUSPENDED")).toBe("SUSPENDED_APPEAL_ONLY");
  });

  it.each(["ACTIVE", "ANON_RESTRICTED"])("%s nhận phiên đầy đủ", (status) => {
    expect(sessionScopeOf(status)).toBe("FULL");
  });
});
