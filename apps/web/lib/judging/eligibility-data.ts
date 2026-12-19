import { judgeAssignmentEligibility } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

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
  const byTeam = await loadJudgeEligibilityForTeams(tx, {
    competitionId: input.competitionId,
    judgeId: input.judgeId,
    teamIds: [input.teamId],
  });
  return { ...byTeam.get(input.teamId)!, assignmentStatus: input.assignmentStatus ?? null };
}

/** Batch QT9 facts for one judge/competition with the same lock and eligibility rules. */
export async function loadJudgeEligibilityForTeams(
  tx: Prisma.TransactionClient,
  input: { competitionId: string; judgeId: string; teamIds: readonly string[] },
): Promise<Map<string, CurrentJudgeEligibility>> {
  const teamIds = [...new Set(input.teamIds)];
  const byTeam = new Map<string, CurrentJudgeEligibility>();
  if (teamIds.length === 0) return byTeam;

  const [invitation, conflicts, activeMembers, bookings] = await Promise.all([
    tx.invitation.findFirst({
      where: {
        kind: "JUDGE",
        competitionId: input.competitionId,
        acceptedById: input.judgeId,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { status: true, coiDeclaredAt: true, facultyReviewVersion: true },
    }),
    tx.judgeConflict.findMany({
      where: { competitionId: input.competitionId, judgeId: input.judgeId },
      select: { teamId: true, faculty: true },
    }),
    tx.teamMember.findMany({
      where: { competitionId: input.competitionId, teamId: { in: teamIds }, leftAt: null },
      orderBy: { id: "asc" },
      select: { teamId: true, id: true },
    }),
    tx.mentorBooking.findMany({
      where: {
        teamId: { in: teamIds },
        status: { in: ["BOOKED", "DONE"] },
        slot: { competitionId: input.competitionId, mentorId: input.judgeId },
      },
      select: { teamId: true, status: true },
    }),
  ]);

  const facultyDeclared = conflicts.some(
    (conflict) => conflict.teamId === null && conflict.faculty !== null,
  );
  const conflictTeams = new Set(conflicts.map(({ teamId }) => teamId));
  const reviews =
    facultyDeclared && invitation?.facultyReviewVersion
      ? await tx.judgeFacultyReview.findMany({
          where: {
            competitionId: input.competitionId,
            judgeId: input.judgeId,
            teamId: { in: teamIds },
            facultyReviewVersion: invitation.facultyReviewVersion,
          },
          orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
          select: { teamId: true, status: true, rosterMemberIds: true },
        })
      : [];

  const latestReviews = new Map<string, (typeof reviews)[number]>();
  for (const review of reviews) {
    if (!latestReviews.has(review.teamId)) latestReviews.set(review.teamId, review);
  }
  const rosters = new Map<string, string[]>();
  for (const member of activeMembers) {
    const roster = rosters.get(member.teamId) ?? [];
    roster.push(member.id.toLowerCase());
    rosters.set(member.teamId, roster);
  }
  const mentorHistory = new Map<string, string[]>();
  for (const booking of bookings) {
    const statuses = mentorHistory.get(booking.teamId) ?? [];
    statuses.push(booking.status);
    mentorHistory.set(booking.teamId, statuses);
  }

  for (const teamId of teamIds) {
    let facultyReviewStatus: "PENDING_REVIEW" | "CONFLICT" | "CLEARED" | null = null;
    if (facultyDeclared) {
      facultyReviewStatus = "PENDING_REVIEW";
      const review = latestReviews.get(teamId);
      const currentRoster = rosters.get(teamId) ?? [];
      const reviewedRoster = review?.rosterMemberIds.map((id) => id.toLowerCase()) ?? [];
      if (
        review &&
        reviewedRoster.length === currentRoster.length &&
        reviewedRoster.every((id, index) => id === currentRoster[index])
      ) {
        facultyReviewStatus = review.status as "CONFLICT" | "CLEARED";
      }
    }

    byTeam.set(
      teamId,
      judgeAssignmentEligibility({
        grantValid: invitation?.status === "ACCEPTED",
        invitationStatus: invitation?.status ?? "PENDING",
        coiDeclared: invitation !== null && invitation.coiDeclaredAt !== null,
        teamConflict: conflictTeams.has(teamId),
        facultyDeclared,
        facultyReviewStatus,
        mentorHistoryStatuses: mentorHistory.get(teamId) ?? [],
        assignmentStatus: null,
      }),
    );
  }
  return byTeam;
}
