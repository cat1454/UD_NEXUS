import { createHash } from "node:crypto";
import {
  ApiError,
  assertAccess,
  canStageRoundResults,
  rankTeams,
  resolveRankedTies,
  transitionCompetition,
  type Principal,
} from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";

import { lockJudgingCompetition } from "./competition-lock";
import { loadJudgeEligibilityForTeams } from "./eligibility-data";
import type {
  listRoundRankingsEndpoint,
  previewRoundDraftResultsEndpoint,
  saveRoundDraftResultsEndpoint,
} from "./results-endpoints";

interface RoundResultsDeps {
  prisma: () => PrismaClient;
  now: () => Date;
  audit: typeof appendAuditLog;
}

export const roundResultsDeps: RoundResultsDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  audit: appendAuditLog,
};

type Tx = Prisma.TransactionClient;
const organizerRoles = ["LEAD", "COLLABORATOR"] as const;
const privateHeaders = { "cache-control": "private, no-store" };

async function organizerRound(db: Tx, roundId: string, principal: Principal) {
  const round = await db.round.findUnique({
    where: { id: roundId },
    select: { competition: { select: { id: true, organizerUnitId: true } } },
  });
  if (!round) throw new ApiError("NOT_FOUND");
  assertAccess(principal, {
    scope: "competition",
    competition: round.competition,
    roles: organizerRoles,
  });
  return round.competition;
}

async function loadRankings(tx: Tx, roundId: string, competitionId: string) {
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
  return { digest, groups, names: new Map(submissions.map(({ team }) => [team.id, team.name])) };
}

export function createListRoundRankingsHandler(
  deps: RoundResultsDeps,
): ApiHandler<typeof listRoundRankingsEndpoint> {
  return async ({ request, params: { roundId } }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const result = await prisma.$transaction(async (tx) => {
      const competition = await organizerRound(tx, roundId, principal);
      await lockJudgingCompetition(tx, competition.id);
      const { groups, names } = await loadRankings(tx, roundId, competition.id);
      return {
        data: groups.flat().map((row) => ({ ...row, teamName: names.get(row.teamId)! })),
        tieGroups: groups
          .filter((group) => group.length > 1)
          .map((group) => ({
            rank: group[0]!.rank,
            teamIds: group.map(({ teamId }) => teamId),
          })),
      };
    });
    return Response.json(result, { headers: privateHeaders });
  };
}

export function createSaveRoundDraftResultsHandler(
  deps: RoundResultsDeps,
): ApiHandler<typeof saveRoundDraftResultsEndpoint> {
  return async ({ request, params: { roundId }, body, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { principal } = await requirePrincipal(prisma, request, now);
    const data = await prisma.$transaction(async (tx) => {
      const scope = await organizerRound(tx, roundId, principal);
      const competition = await lockJudgingCompetition(tx, scope.id);
      const [member] = await tx.$queryRaw<{ role: string }[]>`
        SELECT role FROM organizer_members
        WHERE organizer_unit_id = ${competition.organizerUnitId}::uuid
          AND user_id = ${principal.userId}::uuid AND revoked_at IS NULL
          AND role IN ('LEAD', 'COLLABORATOR') FOR SHARE`;
      if (!member) throw new ApiError("NOT_FOUND");

      // Same competition -> round lock order as API-104 and its worker (@ud-nexus/results-publisher).
      const [round] = await tx.$queryRaw<
        { status: string; results_published_at: Date | null; results_publish_at: Date | null }[]
      >`
        SELECT status, results_published_at, results_publish_at FROM rounds WHERE id = ${roundId}::uuid
          AND competition_id = ${competition.id}::uuid FOR UPDATE`;
      if (!round) throw new ApiError("NOT_FOUND");
      if (
        round.results_published_at ||
        (await tx.competitionResult.findFirst({
          where: { roundId, status: "PUBLISHED" },
          select: { id: true },
        }))
      ) {
        throw new ApiError("RESULTS_ALREADY_PUBLISHED");
      }
      // The scheduled publish must release exactly the draft the organizer confirmed (T-065).
      if (round.results_publish_at) {
        throw new ApiError("CONFLICT", {
          hint: "Vòng đã hẹn giờ công bố. Hủy lịch trước khi sửa dự thảo.",
        });
      }

      const currentCompetition = await tx.competition.findUniqueOrThrow({
        where: { id: competition.id },
        select: { status: true },
      });
      const latestRound = await tx.round.findFirst({
        where: { competitionId: competition.id },
        orderBy: { seq: "desc" },
        select: { id: true },
      });
      const isFinalRound = latestRound?.id === roundId;
      if (!canStageRoundResults(round.status, currentCompetition.status, isFinalRound)) {
        throw new ApiError("CONFLICT", {
          hint: "Chỉ lưu dự thảo khi vòng đang chấm và cuộc thi ở giai đoạn phù hợp.",
        });
      }

      const { groups, names, digest } = await loadRankings(tx, roundId, competition.id);
      const byTeam = new Map(body.results.map((row) => [row.teamId, row]));
      if (
        byTeam.size !== body.results.length ||
        byTeam.size !== names.size ||
        [...byTeam.keys()].some((id) => !names.has(id))
      ) {
        throw new ApiError("VALIDATION_ERROR", {
          hint: "Gửi đúng một kết quả cho mỗi đội có bài nộp hợp lệ của vòng.",
        });
      }
      const ranked = resolveRankedTies(groups, body.tieDecisions);
      const existing = await tx.competitionResult.findMany({
        where: { roundId, status: "STAGED" },
        select: { teamId: true, internalRank: true, tieBreakNote: true },
      });
      const priorByTeam = new Map(existing.map((row) => [row.teamId, row]));
      await tx.competitionResult.deleteMany({
        where: { roundId, status: "STAGED", teamId: { notIn: [...byTeam.keys()] } },
      });

      const saved = [];
      for (const { teamId, averageScore, rank, tieBreakNote } of ranked) {
        const choice = byTeam.get(teamId)!;
        const fields = {
          outcome: choice.outcome,
          awardTitle: choice.awardTitle ?? null,
          publicSummary: choice.publicSummary ?? null,
          councilComment: choice.councilComment ?? null,
          averageScore,
          internalRank: rank,
          tieBreakNote,
        };
        const result = await tx.competitionResult.upsert({
          where: { roundId_teamId: { roundId, teamId } },
          create: { competitionId: competition.id, roundId, teamId, status: "STAGED", ...fields },
          update: fields,
          select: { id: true },
        });
        saved.push({ resultId: result.id, teamId, status: "STAGED", ...fields });
      }

      for (const { orderedTeamIds, reason } of body.tieDecisions) {
        const ranks = new Map(ranked.map((row) => [row.teamId, row.rank]));
        const unchanged = orderedTeamIds.every((id) => {
          const prior = priorByTeam.get(id);
          return prior?.tieBreakNote === reason && prior?.internalRank === ranks.get(id);
        });
        if (unchanged) continue;
        await deps.audit(tx, {
          actorId: principal.userId,
          actorRole: member.role,
          action: "RESULT_TIE_DECIDED",
          targetType: "ROUND",
          targetId: roundId,
          reason,
          afterData: { orderedTeamIds },
          correlationId: toAuditCorrelationId(correlationId),
          createdAt: now,
        });
      }

      await tx.round.update({ where: { id: roundId }, data: { stagedScoringDigest: digest } });
      if (isFinalRound) {
        await tx.competition.updateMany({
          where: { id: competition.id, status: "JUDGING" },
          data: {
            status: transitionCompetition({
              currentStatus: "JUDGING",
              targetStatus: "RESULTS_STAGED",
              action: "stageResults",
              requirementsMet: true,
            }),
          },
        });
      }
      return saved;
    });
    return Response.json({ data }, { headers: privateHeaders });
  };
}

export function createPreviewRoundDraftResultsHandler(
  deps: RoundResultsDeps,
): ApiHandler<typeof previewRoundDraftResultsEndpoint> {
  return async ({ request, params: { roundId } }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    return prisma.$transaction(async (tx) => {
      const competition = await organizerRound(tx, roundId, principal);
      await lockJudgingCompetition(tx, competition.id);
      const round = await tx.round.findUniqueOrThrow({
        where: { id: roundId },
        select: { stagedScoringDigest: true },
      });
      const rows = await tx.competitionResult.findMany({
        where: { roundId, competitionId: competition.id, status: "STAGED" },
        orderBy: [{ team: { name: "asc" } }, { teamId: "asc" }],
        select: {
          id: true,
          teamId: true,
          outcome: true,
          awardTitle: true,
          publicSummary: true,
          councilComment: true,
          team: { select: { name: true } },
        },
      });

      let stale = rows.length > 0;
      if (stale && round.stagedScoringDigest) {
        try {
          const current = await loadRankings(tx, roundId, competition.id);
          stale =
            current.digest !== round.stagedScoringDigest ||
            rows.length !== current.names.size ||
            rows.some((row) => !current.names.has(row.teamId));
        } catch (error) {
          if (!(error instanceof ApiError && error.errorCode === "SCORING_INCOMPLETE")) throw error;
        }
      }
      return Response.json(
        {
          stale,
          publicLayer: rows.flatMap(({ teamId, team, outcome, awardTitle, publicSummary }) =>
            outcome === "AWARDED" || outcome === "ADVANCED"
              ? [{ teamId, teamName: team.name, outcome, awardTitle, publicSummary }]
              : [],
          ),
          privateLayer: rows.map(({ id, teamId, team, outcome, awardTitle, councilComment }) => ({
            resultId: id,
            teamId,
            teamName: team.name,
            outcome,
            awardTitle,
            councilComment,
          })),
        },
        { headers: privateHeaders },
      );
    });
  };
}
