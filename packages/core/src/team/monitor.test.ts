import { describe, expect, it } from "vitest";

import { TEAM_MONITOR_GROUPS, classifyTeamForMonitoring } from "./monitor";

const RULES = { minTeamSize: 2, maxTeamSize: 4, minUniversities: 2 };
const twoSchools = [{ universityId: "a" }, { universityId: "b" }];
const oneSchool = [{ universityId: "a" }, { universityId: "a" }];

describe("classifyTeamForMonitoring", () => {
  it.each([
    [null, "DRAFT_NOT_SUBMITTED"],
    ["DRAFT", "DRAFT_NOT_SUBMITTED"],
    ["LINK_FIX_REQUIRED", "DRAFT_NOT_SUBMITTED"],
    ["SUBMITTED", "SUBMITTED"],
    ["UNDER_REVIEW", "SUBMITTED"],
  ])("đội đạt QT3 với bài nộp %s thuộc nhóm %s", (status, group) => {
    expect(classifyTeamForMonitoring(twoSchools, RULES, status).group).toBe(group);
  });

  it("đội chưa đủ liên trường thuộc NOT_INTER_SCHOOL kể cả khi đã có bài SUBMITTED", () => {
    const result = classifyTeamForMonitoring(oneSchool, RULES, "SUBMITTED");
    expect(result.group).toBe("NOT_INTER_SCHOOL");
    expect(result.eligibility.reasons).toEqual(["INSUFFICIENT_UNIVERSITIES"]);
  });

  it("đội thiếu thành viên thuộc NOT_INTER_SCHOOL", () => {
    expect(classifyTeamForMonitoring([{ universityId: "a" }], RULES, null).group).toBe(
      "NOT_INTER_SCHOOL",
    );
  });

  it("thành viên đã rời không tính vào QT3", () => {
    const members = [...twoSchools, { universityId: "c", leftAt: new Date() }];
    expect(classifyTeamForMonitoring(members.slice(0, 1), RULES, null).group).toBe(
      "NOT_INTER_SCHOOL",
    );
    expect(classifyTeamForMonitoring(members, RULES, null).eligibility.memberCount).toBe(2);
  });

  it("mỗi tổ hợp chỉ ra đúng một trong ba nhóm", () => {
    for (const members of [twoSchools, oneSchool, []]) {
      for (const status of [null, "DRAFT", "SUBMITTED"]) {
        const { group } = classifyTeamForMonitoring(members, RULES, status);
        expect(TEAM_MONITOR_GROUPS.filter((g) => g === group)).toHaveLength(1);
      }
    }
  });
});
