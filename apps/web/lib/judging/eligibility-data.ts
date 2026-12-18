import { judgeAssignmentEligibility } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { getJudgeMentorHistoryStatuses } from "./mentor-history";

export interface CurrentJudgeEligibility {
  readonly status: ReturnType<typeof judgeAssignmentEligibility>["status"];
  readonly eligible: boolean;
  readonly assignmentStatus: string | null;
}

/** Load every QT9 fact under the caller's already-held competition lock. */
export async function loadJudgeEligibilityForTeam(
  tx: Prisma.TransactionClient,
  input: {
    competitionId: string;
    judgeId: string;
    teamId: string;
    assignmentStatus?: string | null;
  },
): Promise<CurrentJudgeEligibility> {
  const invitation = await tx.invitation.findFirst({
    where: {
      kind: "JUDGE",
      competitionId: input.competitionId,
      acceptedById: input.judgeId,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { status: true, coiDeclaredAt: true, facultyReviewVersion: true },
  });
  const invitationStatus = invitation?.status ?? "PENDING";
  const [conflicts, facultyDeclarations, activeMembers, mentorHistoryStatuses] = await Promise.all([
    tx.judgeConflict.findMany({
      where: { competitionId: input.competitionId, judgeId: input.judgeId },
      select: { teamId: true, faculty: true },
    }),
    tx.judgeConflict.count({
      where: {
        competitionId: input.competitionId,
        judgeId: input.judgeId,
        teamId: null,
        faculty: { not: null },
      },
    }),
    tx.teamMember.findMany({
      where: { competitionId: input.competitionId, teamId: input.teamId, leftAt: null },
      orderBy: { id: "asc" },
      select: { id: true },
    }),
    getJudgeMentorHistoryStatuses(tx, input),
  ]);

  let facultyReviewStatus: "PENDING_REVIEW" | "CONFLICT" | "CLEARED" | null = null;
  if (facultyDeclarations > 0) {
    facultyReviewStatus = "PENDING_REVIEW";
    if (invitation?.facultyReviewVersion) {
      const review = await tx.judgeFacultyReview.findFirst({
        where: {
          competitionId: input.competitionId,
          judgeId: input.judgeId,
          teamId: input.teamId,
          facultyReviewVersion: invitation.facultyReviewVersion,
        },
        orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
      });
      const currentRoster = activeMembers.map((member) => member.id.toLowerCase());
      const reviewedRoster = review?.rosterMemberIds.map((id) => id.toLowerCase()) ?? [];
      if (
        review !== null &&
        reviewedRoster.length === currentRoster.length &&
        reviewedRoster.every((id, index) => id === currentRoster[index])
      ) {
        facultyReviewStatus = review.status as "CONFLICT" | "CLEARED";
      }
    }
  }

  return judgeAssignmentEligibility({
    grantValid: invitation?.status === "ACCEPTED",
    invitationStatus,
    coiDeclared: invitation?.coiDeclaredAt !== null && invitation !== null,
    teamConflict: conflicts.some((conflict) => conflict.teamId === input.teamId),
    facultyDeclared: facultyDeclarations > 0,
    facultyReviewStatus,
    mentorHistoryStatuses,
    assignmentStatus: input.assignmentStatus ?? null,
  });
}
