import { describe, expect, it } from "vitest";

import { checkTeamEligibility } from "../team/eligibility";

import { evaluateSubmissionPreflight } from "./preflight";

const eligibility = checkTeamEligibility([{ universityId: "A" }, { universityId: "B" }], {
  minTeamSize: 2,
  maxTeamSize: 4,
  minUniversities: 2,
});
const validInput = {
  eligibility,
  fileScanStatuses: ["CLEAN"],
  linkCheckStatuses: ["PUBLIC_OK"],
  memberVerificationStatuses: ["DOMAIN_VERIFIED", "MANUALLY_VERIFIED"],
};

describe("evaluateSubmissionPreflight", () => {
  it("cho qua khi đủ điều kiện, kể cả khi không đính kèm tệp", () => {
    expect(evaluateSubmissionPreflight(validInput)).toMatchObject({ passed: true });
    expect(evaluateSubmissionPreflight({ ...validInput, fileScanStatuses: [] }).passed).toBe(true);
  });

  it("chặn hồ sơ không có tài liệu và cho phép đính kèm tệp sạch khi có hỗ trợ tải tệp", () => {
    const empty = evaluateSubmissionPreflight({
      ...validInput,
      fileScanStatuses: [],
      linkCheckStatuses: [],
    });
    expect(empty.passed).toBe(false);
    expect(empty.checks.find(({ key }) => key === "LINK_PUBLIC")?.ok).toBe(false);
    expect(evaluateSubmissionPreflight({ ...validInput, linkCheckStatuses: [] }).passed).toBe(true);
  });

  it("chỉ cảnh báo khi thành viên chưa xác minh", () => {
    const result = evaluateSubmissionPreflight({
      ...validInput,
      memberVerificationStatuses: ["DOMAIN_VERIFIED", "UNVERIFIED"],
    });
    expect(result.passed).toBe(true);
    expect(result.checks.filter(({ ok }) => !ok)).toMatchObject([
      { key: "MEMBER_VERIFIED", severity: "WARNING" },
    ]);
  });

  it.each(["PENDING", "INFECTED"])("chặn tệp có trạng thái %s", (status) => {
    const result = evaluateSubmissionPreflight({ ...validInput, fileScanStatuses: [status] });
    expect(result.passed).toBe(false);
    expect(result.checks.find(({ key }) => key === "FILE_FORMAT")?.ok).toBe(false);
  });

  it("trả mọi mục chặn khi sĩ số, liên trường và liên kết cùng thiếu", () => {
    const result = evaluateSubmissionPreflight({
      ...validInput,
      eligibility: checkTeamEligibility([{ universityId: "A" }], {
        minTeamSize: 2,
        maxTeamSize: 4,
        minUniversities: 2,
      }),
      linkCheckStatuses: ["BLOCKED_DOMAIN"],
    });
    expect(result.passed).toBe(false);
    expect(result.checks.filter(({ ok }) => !ok).map(({ key }) => key)).toEqual([
      "TEAM_SIZE",
      "INTER_SCHOOL",
      "LINK_PUBLIC",
    ]);
  });

  it("bỏ qua mục INTER_SCHOOL và cho đội cùng trường đạt khi requiresInterSchool = false", () => {
    const result = evaluateSubmissionPreflight({
      ...validInput,
      eligibility: checkTeamEligibility([{ universityId: "A" }, { universityId: "A" }], {
        minTeamSize: 2,
        maxTeamSize: 4,
        minUniversities: 1,
      }),
      requiresInterSchool: false,
    });
    expect(result.passed).toBe(true);
    expect(result.checks.find(({ key }) => key === "INTER_SCHOOL")).toBeUndefined();
  });

  it("chặn đội cùng trường khi requiresInterSchool = true (mặc định)", () => {
    const result = evaluateSubmissionPreflight({
      ...validInput,
      eligibility: checkTeamEligibility([{ universityId: "A" }, { universityId: "A" }], {
        minTeamSize: 2,
        maxTeamSize: 4,
        minUniversities: 2,
      }),
      requiresInterSchool: true,
    });
    expect(result.passed).toBe(false);
    expect(result.checks.find(({ key }) => key === "INTER_SCHOOL")?.ok).toBe(false);
  });
});
