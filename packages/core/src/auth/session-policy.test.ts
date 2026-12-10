import { describe, expect, it } from "vitest";

import {
  SESSION_TOUCH_INTERVAL_MS,
  initialSessionTimes,
  isSensitiveSessionRole,
  renewSessionExpiry,
  sessionScopeOf,
  sessionState,
  tightenSessionForSensitiveRole,
  type SessionTimesSnapshot,
} from "./session-policy";

const NOW = new Date("2026-12-09T03:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const at = (ms: number) => new Date(NOW.getTime() + ms);

const role = (systemRole: string, hasOrganizerRole = false) => ({ systemRole, hasOrganizerRole });

describe("isSensitiveSessionRole (D01)", () => {
  it.each([
    ["ADMIN", false, true],
    ["STAFF", false, true],
    ["STUDENT", true, true],
    ["STUDENT", false, false],
    ["UNKNOWN", false, false],
  ] as const)("system_role %s, BTC = %s → %s", (systemRole, hasOrganizerRole, expected) => {
    expect(isSensitiveSessionRole(role(systemRole, hasOrganizerRole))).toBe(expected);
  });
});

describe("initialSessionTimes (D01)", () => {
  it.each(["ADMIN", "STAFF"])("%s: 30 phút không hoạt động, trần 12 giờ", (systemRole) => {
    expect(initialSessionTimes(role(systemRole), NOW)).toEqual({
      idleTimeoutMinutes: 30,
      expiresAt: at(30 * MINUTE),
      absoluteExpiresAt: at(12 * HOUR),
    });
  });

  it("sinh viên là thành viên BTC: mức của BTC (30 phút, 12 giờ)", () => {
    expect(initialSessionTimes(role("STUDENT", true), NOW)).toEqual({
      idleTimeoutMinutes: 30,
      expiresAt: at(30 * MINUTE),
      absoluteExpiresAt: at(12 * HOUR),
    });
  });

  it("STUDENT: trượt 7 ngày, trần 30 ngày", () => {
    expect(initialSessionTimes(role("STUDENT"), NOW)).toEqual({
      idleTimeoutMinutes: null,
      expiresAt: at(7 * DAY),
      absoluteExpiresAt: at(30 * DAY),
    });
  });

  it("vai trò lạ dùng mức của sinh viên (không nới hơn)", () => {
    expect(initialSessionTimes(role("UNKNOWN"), NOW).idleTimeoutMinutes).toBeNull();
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

describe("tightenSessionForSensitiveRole (D01)", () => {
  const studentSession = {
    idleTimeoutMinutes: null,
    expiresAt: at(7 * DAY),
    lastSeenAt: NOW,
    absoluteExpiresAt: at(30 * DAY),
  };

  it("phiên sinh viên vừa thành BTC: nhàn rỗi 30 phút tính từ lúc hoạt động, trần 12 giờ", () => {
    const now = at(2 * DAY);
    expect(tightenSessionForSensitiveRole(studentSession, now)).toEqual({
      idleTimeoutMinutes: 30,
      expiresAt: new Date(now.getTime() + 30 * MINUTE),
      absoluteExpiresAt: new Date(now.getTime() + 12 * HOUR),
      lastSeenAt: now,
    });
  });

  it("không nới trần tuyệt đối đang có khi trần đó sớm hơn 12 giờ", () => {
    const now = at(30 * DAY - 10 * MINUTE);
    expect(tightenSessionForSensitiveRole(studentSession, now)).toMatchObject({
      expiresAt: at(30 * DAY),
      absoluteExpiresAt: at(30 * DAY),
    });
  });

  it("phiên đã ở mức nhạy cảm thì không đổi (null)", () => {
    expect(
      tightenSessionForSensitiveRole({ ...studentSession, idleTimeoutMinutes: 30 }, NOW),
    ).toBeNull();
  });
});
