import { describe, expect, it } from "vitest";
import {
  countEligibleAssignedJudges,
  hasMinimumEligibleJudges,
  judgeAssignmentEligibility,
} from "./assignment-eligibility";

const base = {
  grantValid: true,
  invitationStatus: "ACCEPTED",
  coiDeclared: true,
  teamConflict: false,
  facultyDeclared: false,
  facultyReviewStatus: null,
  mentorHistoryStatuses: [],
  advisesTeam: false,
  assignmentStatus: null,
} as const;

describe("QT9 judge assignment eligibility", () => {
  it("fails closed for undeclared COI, pending review, and revoked judges", () => {
    expect(judgeAssignmentEligibility({ ...base, coiDeclared: false }).status).toBe(
      "COI_UNDECLARED",
    );
    expect(
      judgeAssignmentEligibility({
        ...base,
        facultyDeclared: true,
        facultyReviewStatus: "PENDING_REVIEW",
      }).status,
    ).toBe("FACULTY_REVIEW_PENDING");
    expect(judgeAssignmentEligibility({ ...base, invitationStatus: "REVOKED" }).status).toBe(
      "JUDGE_REVOKED",
    );
    expect(judgeAssignmentEligibility({ ...base, grantValid: false }).status).toBe(
      "INVITATION_NOT_ACCEPTED",
    );
  });

  it("does not let a faculty clearance override team or mentor COI", () => {
    expect(
      judgeAssignmentEligibility({ ...base, teamConflict: true, facultyReviewStatus: "CLEARED" })
        .status,
    ).toBe("COI_CONFLICT");
    for (const status of ["BOOKED", "DONE"] as const) {
      expect(
        judgeAssignmentEligibility({
          ...base,
          facultyDeclared: true,
          facultyReviewStatus: "CLEARED",
          mentorHistoryStatuses: [status],
        }).status,
      ).toBe("COI_CONFLICT");
    }
  });

  it("chặn giảng viên hướng dẫn đề tài của đội dù đã khai không xung đột", () => {
    expect(judgeAssignmentEligibility({ ...base, advisesTeam: true }).status).toBe("COI_CONFLICT");
  });

  it("giữ bảng điểm đã khóa của giám khảo đã rút, trừ khi có xung đột lợi ích", () => {
    const revoked = { ...base, grantValid: false, invitationStatus: "REVOKED", scoreLocked: true };
    expect(judgeAssignmentEligibility(revoked).status).toBe("ELIGIBLE");
    expect(judgeAssignmentEligibility({ ...revoked, teamConflict: true }).status).toBe(
      "COI_CONFLICT",
    );
    expect(judgeAssignmentEligibility({ ...revoked, scoreLocked: false }).status).toBe(
      "JUDGE_REVOKED",
    );
  });

  it("allows cancelled mentor history and a current cleared review", () => {
    expect(
      judgeAssignmentEligibility({
        ...base,
        facultyDeclared: true,
        facultyReviewStatus: "CLEARED",
        mentorHistoryStatuses: ["CANCELLED"],
      }),
    ).toMatchObject({ status: "ELIGIBLE", eligible: true });
  });
});

describe("minimum eligible judge gate", () => {
  it("counts unique eligible active assignments and ignores replaced or ineligible rows", () => {
    const assignments = [
      { judgeId: "JUDGE-A", eligibility: "ELIGIBLE", assignmentStatus: "ASSIGNED" },
      { judgeId: "judge-a", eligibility: "ELIGIBLE", assignmentStatus: "IN_PROGRESS" },
      { judgeId: "judge-b", eligibility: "ELIGIBLE", assignmentStatus: "LOCKED" },
      { judgeId: "judge-c", eligibility: "ELIGIBLE", assignmentStatus: "REPLACED" },
      { judgeId: "judge-d", eligibility: "COI_CONFLICT", assignmentStatus: "ASSIGNED" },
    ] as const;

    expect(countEligibleAssignedJudges(assignments)).toBe(2);
    expect(hasMinimumEligibleJudges(assignments)).toBe(true);
    expect(hasMinimumEligibleJudges(assignments, 3)).toBe(false);
  });

  it("rejects invalid minimum values", () => {
    expect(hasMinimumEligibleJudges([], 0)).toBe(false);
    expect(hasMinimumEligibleJudges([], 1.5)).toBe(false);
  });
});
