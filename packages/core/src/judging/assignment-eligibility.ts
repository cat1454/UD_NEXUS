export type JudgeAssignmentEligibilityStatus =
  | "ELIGIBLE"
  | "COI_CONFLICT"
  | "FACULTY_REVIEW_PENDING"
  | "COI_UNDECLARED"
  | "INVITATION_NOT_ACCEPTED"
  | "JUDGE_REVOKED";

export interface JudgeAssignmentEligibilityInput {
  readonly grantValid: boolean;
  readonly invitationStatus: string;
  readonly coiDeclared: boolean;
  readonly teamConflict: boolean;
  readonly facultyDeclared: boolean;
  readonly facultyReviewStatus: "PENDING_REVIEW" | "CONFLICT" | "CLEARED" | null;
  readonly mentorHistoryStatuses: readonly string[];
  /** Đã nhận hướng dẫn đề tài nghiên cứu gắn với đội; tính như từng cố vấn đội. */
  readonly advisesTeam: boolean;
  /** Đang xét bảng điểm đã khóa: rút giám khảo (API-168) không làm mất điểm đã chấm. */
  readonly scoreLocked?: boolean;
  readonly assignmentStatus: string | null;
}

export interface JudgeAssignmentEligibility {
  readonly status: JudgeAssignmentEligibilityStatus;
  readonly assignmentStatus: string | null;
  readonly eligible: boolean;
}

export interface JudgeEligibilityAssignment {
  readonly judgeId: string;
  readonly eligibility: JudgeAssignmentEligibilityStatus;
  readonly assignmentStatus: string;
}

/** Pure QT9 decision shared by assignment and scoring handlers. */
export function judgeAssignmentEligibility(
  input: JudgeAssignmentEligibilityInput,
): JudgeAssignmentEligibility {
  let status: JudgeAssignmentEligibilityStatus = "ELIGIBLE";

  const isRevoked = input.invitationStatus === "REVOKED";
  if (isRevoked && !input.scoreLocked) {
    status = "JUDGE_REVOKED";
  } else if (!isRevoked && (!input.grantValid || input.invitationStatus !== "ACCEPTED")) {
    status = "INVITATION_NOT_ACCEPTED";
  } else if (!input.coiDeclared) {
    status = "COI_UNDECLARED";
  } else if (
    input.teamConflict ||
    input.advisesTeam ||
    input.facultyReviewStatus === "CONFLICT" ||
    input.mentorHistoryStatuses.some(
      (bookingStatus) => bookingStatus === "BOOKED" || bookingStatus === "DONE",
    )
  ) {
    status = "COI_CONFLICT";
  } else if (input.facultyDeclared && input.facultyReviewStatus !== "CLEARED") {
    status = "FACULTY_REVIEW_PENDING";
  }

  return { status, assignmentStatus: input.assignmentStatus, eligible: status === "ELIGIBLE" };
}

/** Shared API-87/API-98 minimum gate; duplicate IDs and replaced/history rows never count. */
export function countEligibleAssignedJudges(
  assignments: readonly JudgeEligibilityAssignment[],
): number {
  const eligibleIds = new Set<string>();
  for (const assignment of assignments) {
    if (
      assignment.eligibility === "ELIGIBLE" &&
      ["ASSIGNED", "IN_PROGRESS", "LOCKED"].includes(assignment.assignmentStatus)
    ) {
      eligibleIds.add(assignment.judgeId.toLowerCase());
    }
  }
  return eligibleIds.size;
}

export function hasMinimumEligibleJudges(
  assignments: readonly JudgeEligibilityAssignment[],
  minimum = 2,
): boolean {
  return (
    Number.isInteger(minimum) && minimum > 0 && countEligibleAssignedJudges(assignments) >= minimum
  );
}
