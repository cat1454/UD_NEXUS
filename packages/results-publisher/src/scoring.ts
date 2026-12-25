// Dữ liệu chấm điểm dùng chung cho API-101/102/103 (T-064), API-104 và Worker công bố (T-065).
// Mọi hàm chạy dưới khóa cuộc thi mà nơi gọi đang giữ, để điểm không đổi giữa lúc đọc và lúc ghi.
import { createHash } from "node:crypto";

import { ApiError, judgeAssignmentEligibility, rankTeams } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

type Tx = Prisma.TransactionClient;

interface RoundRankings {
  readonly digest: string;
  readonly groups: ReturnType<typeof rankTeams>;
  readonly names: Map<string, string>;
}

interface RoundReportRankings extends RoundRankings {
  readonly criteria: { readonly id: string; readonly name: string }[];
  readonly criterionAverages: Map<string, number[]>;
  readonly universities: Map<string, { id: string; name: string }[]>;
}

export interface CurrentJudgeEligibility {
  readonly status: ReturnType<typeof judgeAssignmentEligibility>["status"];
  readonly eligible: boolean;
  readonly assignmentStatus: string | null;
}

/** Load every QT9 fact. Writers must already hold the competition lock; readers use one RepeatableRead snapshot. */
export async function loadJudgeEligibilityForTeam(
  tx: Prisma.TransactionClient,
  input: {
    competitionId: string;
    judgeId: string;
    teamId: string;
    assignmentStatus?: string | null;
    /** Chỉ truyền khi xét bảng điểm đã khóa, xem `loadJudgeEligibilityForTeams`. */
    scoreLockedAt?: Date | null;
  },
): Promise<CurrentJudgeEligibility> {
  const byTeam = await loadJudgeEligibilityForTeams(tx, {
    competitionId: input.competitionId,
    judgeId: input.judgeId,
    teamIds: [input.teamId],
    ...(input.scoreLockedAt === undefined
      ? {}
      : { scoreLockedAtByTeam: new Map([[input.teamId, input.scoreLockedAt]]) }),
  });
  return { ...byTeam.get(input.teamId)!, assignmentStatus: input.assignmentStatus ?? null };
}

/**
 * Batch QT9 facts for one judge/competition with the same lock and eligibility rules.
 *
 * Đội có trong `scoreLockedAtByTeam` được xét theo bảng điểm đã khóa: điểm vẫn tính khi giám khảo bị
 * rút sau đó (API-168) hoặc chỉ nhận hướng dẫn đội sau lúc khóa điểm.
 */
export async function loadJudgeEligibilityForTeams(
  tx: Prisma.TransactionClient,
  input: {
    competitionId: string;
    judgeId: string;
    teamIds: readonly string[];
    scoreLockedAtByTeam?: ReadonlyMap<string, Date | null>;
  },
): Promise<Map<string, CurrentJudgeEligibility>> {
  const teamIds = [...new Set(input.teamIds)];
  const byTeam = new Map<string, CurrentJudgeEligibility>();
  if (teamIds.length === 0) return byTeam;

  // Chỉ tính khi giảng viên đã đồng ý, để đội không loại được giám khảo bằng cách tự điền tên họ.
  const advisorApproval = { actorId: input.judgeId, stage: "ADVISOR", approved: true };
  const [invitation, conflicts, activeMembers, bookings, advisedLinks] = await Promise.all([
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
    tx.researchCompetitionLink.findMany({
      where: {
        competitionId: input.competitionId,
        teamId: { in: teamIds },
        project: { decisions: { some: advisorApproval } },
      },
      select: {
        teamId: true,
        project: {
          select: {
            decisions: {
              where: advisorApproval,
              orderBy: { createdAt: "asc" },
              take: 1,
              select: { createdAt: true },
            },
          },
        },
      },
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

  const advisedTeams = new Set(
    advisedLinks
      .filter(({ teamId, project }) => {
        const lockedAt = input.scoreLockedAtByTeam?.get(teamId);
        return !lockedAt || project.decisions.some(({ createdAt }) => createdAt <= lockedAt);
      })
      .map(({ teamId }) => teamId),
  );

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
        advisesTeam: advisedTeams.has(teamId),
        scoreLocked: input.scoreLockedAtByTeam?.has(teamId) ?? false,
        assignmentStatus: null,
      }),
    );
  }
  return byTeam;
}

/** Bảng xếp hạng và dấu phiên bản điểm (`rounds.staged_scoring_digest`) của vòng. */
export function loadRoundRankings(
  tx: Tx,
  roundId: string,
  competitionId: string,
): Promise<RoundRankings>;
export function loadRoundRankings(
  tx: Tx,
  roundId: string,
  competitionId: string,
  options: { includeReportDetails: true },
): Promise<RoundReportRankings>;
export async function loadRoundRankings(
  tx: Tx,
  roundId: string,
  competitionId: string,
  options?: { includeReportDetails?: boolean },
): Promise<RoundRankings | RoundReportRankings> {
  const [rubric, submissions, assignments] = await Promise.all([
    tx.rubricCriterion.findMany({
      where: { competitionId },
      orderBy: { tieBreakPriority: "asc" },
      select: { id: true },
    }),
    tx.submission.findMany({
      where: {
        roundId,
        status: { in: ["SUBMITTED", "UNDER_REVIEW"] },
        team: { competitionId, status: { not: "WITHDRAWN" } },
      },
      select: { id: true, team: { select: { id: true, name: true } } },
      orderBy: { teamId: "asc" },
    }),
    tx.judgeAssignment.findMany({
      where: { competitionId, roundId, status: "LOCKED", score: { status: "LOCKED" } },
      select: {
        judgeId: true,
        submissionId: true,
        score: {
          select: {
            submissionId: true,
            lockedAt: true,
            scoreItems: { select: { criterionId: true, value: true } },
          },
        },
      },
    }),
  ]);
  const bySubmission = new Map(submissions.map(({ id, team }) => [id, team.id]));
  const scorecardsByTeam = new Map<string, number[][]>(
    submissions.map(({ team }) => [team.id, []]),
  );
  const cardsByJudge = new Map<string, Map<string, { values: number[]; lockedAt: Date | null }>>();
  const inputs: string[] = [];
  for (const { judgeId, submissionId, score } of assignments) {
    const teamId = bySubmission.get(submissionId);
    if (
      !teamId ||
      score?.submissionId !== submissionId ||
      score.scoreItems.length !== rubric.length
    )
      continue;
    const valuesByCriterion = new Map(
      score.scoreItems.map(({ criterionId, value }) => [criterionId, Number(value)]),
    );
    const values = rubric.flatMap(({ id }) => {
      const value = valuesByCriterion.get(id);
      return value === undefined ? [] : [value];
    });
    if (values.length !== rubric.length) continue;
    let cards = cardsByJudge.get(judgeId);
    if (!cards) {
      cards = new Map<string, { values: number[]; lockedAt: Date | null }>();
      cardsByJudge.set(judgeId, cards);
    }
    cards.set(teamId, { values, lockedAt: score.lockedAt });
  }

  // Batch by judge so teams share the same eligibility lookup used by T-063.
  for (const [judgeId, cards] of cardsByJudge) {
    const eligibility = await loadJudgeEligibilityForTeams(tx, {
      competitionId,
      judgeId,
      teamIds: [...cards.keys()],
      scoreLockedAtByTeam: new Map([...cards].map(([teamId, { lockedAt }]) => [teamId, lockedAt])),
    });
    for (const [teamId, { values, lockedAt }] of cards) {
      if (eligibility.get(teamId)?.eligible) {
        scorecardsByTeam.get(teamId)!.push(values);
        inputs.push(JSON.stringify([teamId, judgeId, lockedAt, values]));
      }
    }
  }
  const groups = rankTeams(
    rubric.length,
    submissions.map(({ team }) => ({
      teamId: team.id,
      scorecards: scorecardsByTeam.get(team.id)!,
    })),
  );
  const digest = createHash("sha256")
    .update(JSON.stringify([rubric.map((c) => c.id), inputs.sort()]))
    .digest("hex");
  const base: RoundRankings = {
    digest,
    groups,
    names: new Map(submissions.map(({ team }) => [team.id, team.name])),
  };
  if (!options?.includeReportDetails) return base;

  const teamIds = [...scorecardsByTeam.keys()];
  const [criteria, members] = await Promise.all([
    tx.rubricCriterion.findMany({
      where: { competitionId },
      orderBy: { tieBreakPriority: "asc" },
      select: { id: true, name: true },
    }),
    tx.teamMember.findMany({
      where: { competitionId, teamId: { in: teamIds }, leftAt: null },
      select: { teamId: true, university: { select: { id: true, name: true } } },
    }),
  ]);
  const criterionAverages = new Map(
    [...scorecardsByTeam].map(([teamId, scorecards]) => [
      teamId,
      rubric.map(
        (_, index) =>
          scorecards.reduce((sum, scorecard) => sum + scorecard[index]!, 0) / scorecards.length,
      ),
    ]),
  );
  const universities = new Map(
    teamIds.map((teamId) => [teamId, [] as { id: string; name: string }[]]),
  );
  for (const { teamId, university } of members) {
    const teamUniversities = universities.get(teamId)!;
    if (!teamUniversities.some(({ id }) => id === university.id)) teamUniversities.push(university);
  }
  for (const teamUniversities of universities.values()) {
    teamUniversities.sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }
  return {
    ...base,
    criteria,
    criterionAverages,
    universities,
  };
}

/**
 * "Chưa chốt điểm thì không được công bố": false khi còn bảng điểm đã mở khóa qua API-100 mà chưa khóa
 * lại, khi điểm hợp lệ không đủ để xếp hạng, hoặc khi dự thảo đã lưu không còn khớp điểm hiện tại
 * (cùng cách tính `stale` của API-103). API-104 và Worker cùng gọi hàm này trong giao dịch công bố.
 */
export async function scoresFinalized(
  tx: Tx,
  round: { readonly id: string; readonly competitionId: string },
): Promise<boolean> {
  const unlocked = await tx.score.findFirst({
    where: {
      status: { not: "LOCKED" },
      unlockedById: { not: null },
      submission: { roundId: round.id },
      assignment: { roundId: round.id, status: { not: "REPLACED" } },
    },
    select: { id: true },
  });
  if (unlocked) return false;
  const { stagedScoringDigest } = await tx.round.findUniqueOrThrow({
    where: { id: round.id },
    select: { stagedScoringDigest: true },
  });
  if (!stagedScoringDigest) return false;
  try {
    const current = await loadRoundRankings(tx, round.id, round.competitionId);
    return current.digest === stagedScoringDigest;
  } catch (error) {
    if (error instanceof ApiError && error.errorCode === "SCORING_INCOMPLETE") return false;
    throw error;
  }
}
