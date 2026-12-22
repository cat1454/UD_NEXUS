import { describe, expect, it } from "vitest";

import { checkTeamRecruitmentInput, teamRecruitmentClosedReason } from "./recruitment";

const NOW = new Date("2027-01-05T10:00:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const open = {
  closedReason: null,
  applyDeadline: later(30),
  teamStatus: "RECRUITING",
  memberCount: 2,
  competition: { status: "PUBLISHED", maxTeamSize: 4, registrationDeadline: later(60) },
};

describe("teamRecruitmentClosedReason", () => {
  it("tin còn hạn của đội còn chỗ đang mở, kể cả khi đội đã đủ điều kiện dự thi", () => {
    expect(teamRecruitmentClosedReason(open, NOW)).toBeNull();
    expect(teamRecruitmentClosedReason({ ...open, teamStatus: "ELIGIBLE" }, NOW)).toBeNull();
  });

  it.each([
    [{ closedReason: "CLOSED_BY_LEADER" }, "CLOSED_BY_LEADER"],
    [{ teamStatus: "WITHDRAWN" }, "TEAM_WITHDRAWN"],
    [{ memberCount: 4 }, "TEAM_FULL"],
    [{ competition: { ...open.competition, status: "CLOSED" } }, "REGISTRATION_CLOSED"],
    [
      { competition: { ...open.competition, registrationDeadline: later(-1) } },
      "REGISTRATION_CLOSED",
    ],
    [{ applyDeadline: NOW }, "APPLY_DEADLINE_PASSED"],
  ])("đóng với %j", (change, reason) => {
    expect(teamRecruitmentClosedReason({ ...open, ...change }, NOW)).toBe(reason);
  });

  it("giữ lý do đã lưu dù sau đó đội rút", () => {
    const snapshot = { ...open, closedReason: "TEAM_FULL", teamStatus: "WITHDRAWN" };
    expect(teamRecruitmentClosedReason(snapshot, NOW)).toBe("TEAM_FULL");
  });
});

describe("checkTeamRecruitmentInput", () => {
  const limits = { openSeats: 2, registrationDeadline: later(60) };

  it("nhận số người bằng đúng số chỗ còn lại và hạn trùng hạn đăng ký", () => {
    expect(
      checkTeamRecruitmentInput({ slots: 2, applyDeadline: later(60) }, limits, NOW),
    ).toBeNull();
  });

  it("từ chối khi quá số chỗ, hạn đã qua hoặc sau hạn đăng ký", () => {
    expect(checkTeamRecruitmentInput({ slots: 3, applyDeadline: later(5) }, limits, NOW)).toBe(
      "SLOTS_EXCEED_OPEN_SEATS",
    );
    for (const applyDeadline of [NOW, later(61)]) {
      expect(checkTeamRecruitmentInput({ slots: 1, applyDeadline }, limits, NOW)).toBe(
        "DEADLINE_OUT_OF_RANGE",
      );
    }
  });
});
