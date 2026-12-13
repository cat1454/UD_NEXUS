import { describe, expect, it } from "vitest";

import {
  checkTeamEligibility,
  type TeamEligibilityMember,
  type TeamEligibilityRules,
} from "./eligibility";

const DEFAULT_RULES: TeamEligibilityRules = {
  minTeamSize: 2,
  maxTeamSize: 4,
  minUniversities: 2,
};

function member(universityId: string, leftAt: Date | null = null): TeamEligibilityMember {
  return { universityId, leftAt };
}

describe("checkTeamEligibility (QT3)", () => {
  it("đủ sĩ số tối thiểu và đủ trường → ELIGIBLE, vẫn còn chỗ", () => {
    const result = checkTeamEligibility([member("DUT"), member("DUE")], DEFAULT_RULES);

    expect(result).toEqual({
      eligible: true,
      status: "ELIGIBLE",
      memberCount: 2,
      universityCount: 2,
      teamSizeOk: true,
      interSchoolOk: true,
      hasOpenSlot: true,
      reasons: [],
    });
  });

  it("đủ sĩ số tối đa và đủ trường → ELIGIBLE, hết chỗ nhận thêm", () => {
    const result = checkTeamEligibility(
      [member("DUT"), member("DUE"), member("VKU"), member("DUT")],
      DEFAULT_RULES,
    );

    expect(result).toEqual({
      eligible: true,
      status: "ELIGIBLE",
      memberCount: 4,
      universityCount: 3,
      teamSizeOk: true,
      interSchoolOk: true,
      hasOpenSlot: false,
      reasons: [],
    });
  });

  it("đủ sĩ số nhưng thiếu trường (3 người cùng 1 trường khi minUniversities = 2) → RECRUITING", () => {
    const result = checkTeamEligibility(
      [member("DUT"), member("DUT"), member("DUT")],
      DEFAULT_RULES,
    );

    expect(result).toEqual({
      eligible: false,
      status: "RECRUITING",
      memberCount: 3,
      universityCount: 1,
      teamSizeOk: true,
      interSchoolOk: false,
      hasOpenSlot: true,
      reasons: ["INSUFFICIENT_UNIVERSITIES"],
    });
  });

  it("đủ trường nhưng thiếu sĩ số → RECRUITING kèm TEAM_TOO_SMALL", () => {
    const result = checkTeamEligibility([member("DUT"), member("DUE")], {
      minTeamSize: 3,
      maxTeamSize: 5,
      minUniversities: 2,
    });

    expect(result).toMatchObject({
      eligible: false,
      status: "RECRUITING",
      memberCount: 2,
      universityCount: 2,
      teamSizeOk: false,
      interSchoolOk: true,
      hasOpenSlot: true,
      reasons: ["TEAM_TOO_SMALL"],
    });
  });

  it("thiếu cả sĩ số lẫn số trường (đội mới tạo 1 người hoặc rỗng) → trả đủ 2 lý do", () => {
    expect(checkTeamEligibility([member("DUT")], DEFAULT_RULES)).toMatchObject({
      eligible: false,
      status: "RECRUITING",
      memberCount: 1,
      universityCount: 1,
      reasons: ["TEAM_TOO_SMALL", "INSUFFICIENT_UNIVERSITIES"],
    });

    expect(checkTeamEligibility([], DEFAULT_RULES)).toMatchObject({
      eligible: false,
      status: "RECRUITING",
      memberCount: 0,
      universityCount: 0,
      reasons: ["TEAM_TOO_SMALL", "INSUFFICIENT_UNIVERSITIES"],
    });
  });

  it("vượt quy mô tối đa → RECRUITING kèm TEAM_TOO_LARGE và hết chỗ", () => {
    const result = checkTeamEligibility(
      [member("DUT"), member("DUE"), member("VKU"), member("UTE"), member("UED")],
      DEFAULT_RULES,
    );

    expect(result).toEqual({
      eligible: false,
      status: "RECRUITING",
      memberCount: 5,
      universityCount: 5,
      teamSizeOk: false,
      interSchoolOk: true,
      hasOpenSlot: false,
      reasons: ["TEAM_TOO_LARGE"],
    });
  });

  it("vừa vượt quy mô vừa thiếu trường → trả đủ cả 2 lý do theo thứ tự cố định", () => {
    const result = checkTeamEligibility(
      [member("DUT"), member("DUT"), member("DUT"), member("DUT"), member("DUT")],
      DEFAULT_RULES,
    );

    expect(result).toMatchObject({
      eligible: false,
      status: "RECRUITING",
      memberCount: 5,
      universityCount: 1,
      teamSizeOk: false,
      interSchoolOk: false,
      hasOpenSlot: false,
      reasons: ["TEAM_TOO_LARGE", "INSUFFICIENT_UNIVERSITIES"],
    });
  });

  it("cuộc thi cho phép cùng trường (minUniversities = 1) thì đội cùng trường vẫn ELIGIBLE", () => {
    const result = checkTeamEligibility([member("DUT"), member("DUT")], {
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 1,
    });

    expect(result.eligible).toBe(true);
    expect(result.status).toBe("ELIGIBLE");
    expect(result.reasons).toEqual([]);
  });

  it("bỏ qua thành viên đã rời đội (leftAt khác null) khi tính lại điều kiện QT3", () => {
    const leftAt = new Date("2026-12-10T08:00:00Z");
    const result = checkTeamEligibility(
      [member("DUT"), member("DUT"), member("DUE", leftAt)],
      DEFAULT_RULES,
    );

    expect(result).toMatchObject({
      eligible: false,
      status: "RECRUITING",
      memberCount: 2,
      universityCount: 1,
      teamSizeOk: true,
      interSchoolOk: false,
      reasons: ["INSUFFICIENT_UNIVERSITIES"],
    });
  });

  it("chấp nhận thành viên không truyền trường leftAt và không làm thay đổi mảng đầu vào", () => {
    const members = [{ universityId: "DUT" }, { universityId: "DUE" }] as const;
    const result = checkTeamEligibility(members, DEFAULT_RULES);

    expect(result.eligible).toBe(true);
    expect(members).toHaveLength(2);
  });

  it.each([
    ["minTeamSize < 1", { minTeamSize: 0, maxTeamSize: 4, minUniversities: 2 }],
    ["minTeamSize không phải số nguyên", { minTeamSize: 1.5, maxTeamSize: 4, minUniversities: 2 }],
    ["maxTeamSize < minTeamSize", { minTeamSize: 4, maxTeamSize: 2, minUniversities: 2 }],
    ["minUniversities < 1", { minTeamSize: 2, maxTeamSize: 4, minUniversities: 0 }],
    ["minUniversities âm", { minTeamSize: 2, maxTeamSize: 4, minUniversities: -1 }],
    ["minUniversities > maxTeamSize", { minTeamSize: 2, maxTeamSize: 2, minUniversities: 3 }],
  ])("ném RangeError khi cấu hình cuộc thi không hợp lệ: %s", (_name, rules) => {
    expect(() => checkTeamEligibility([], rules)).toThrow(RangeError);
  });

  it("ném RangeError khi universityId của thành viên rỗng", () => {
    expect(() => checkTeamEligibility([member("")], DEFAULT_RULES)).toThrow(RangeError);
    expect(() => checkTeamEligibility([member("   ")], DEFAULT_RULES)).toThrow(RangeError);
  });
});
