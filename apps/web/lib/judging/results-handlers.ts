import {
  ApiError,
  ORGANIZER_MEMBER_ROLES,
  RANKED_AWARD_TITLES,
  assertAccess,
  canStageRoundResults,
  resolveRankedTies,
  validateCouncilSelection,
  transitionCompetition,
  type Principal,
} from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";
import { loadRoundRankings } from "@ud-nexus/results-publisher";

import type { ApiHandler } from "@/lib/api/route";
import { assertCompetitionOrganizer } from "@/lib/access/competition-organizer";
import { requirePrincipal } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";

import { councilSummaryFor } from "./council-handlers";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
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
const privateHeaders = { "cache-control": "private, no-store" };

async function organizerRound(db: Tx, roundId: string, principal: Principal) {
  const round = await db.round.findUnique({
    where: { id: roundId },
    select: { competition: { select: { id: true, organizerUnitId: true } } },
  });
  if (!round) throw new ApiError("NOT_FOUND");
  assertAccess(principal, {
    scope: "competitionOrganizer",
    competition: round.competition,
    roles: ORGANIZER_MEMBER_ROLES,
  });
  return round.competition;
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
      const { groups, names } = await loadRoundRankings(tx, roundId, competition.id);
      const council = await councilSummaryFor(tx, roundId);
      const prior = council
        ? await tx.competitionResult.findMany({
            where: { roundId, status: "STAGED", tieBreakNote: { not: null } },
            orderBy: { internalRank: "asc" },
            select: { teamId: true, tieBreakNote: true },
          })
        : [];
      return {
        council,
        data: groups.flat().map((row) => ({ ...row, teamName: names.get(row.teamId)! })),
        tieGroups: groups
          .filter((group) => group.length > 1)
          .map((group) => {
            const teamIds = group.map(({ teamId }) => teamId);
            const previous = prior.filter((p) => teamIds.includes(p.teamId));
            return {
              rank: group[0]!.rank,
              teamIds,
              ...(previous.length === teamIds.length &&
              previous.every((p) => p.tieBreakNote === previous[0]?.tieBreakNote)
                ? {
                    orderedTeamIds: previous.map((p) => p.teamId),
                    reason: previous[0]!.tieBreakNote,
                  }
                : {}),
            };
          }),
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
      const actorRole = await assertCompetitionOrganizer(tx, {
        principal,
        competition,
        roles: ORGANIZER_MEMBER_ROLES,
      });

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
        select: { status: true, councilRequired: true },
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

      const { groups, names, digest } = await loadRoundRankings(tx, roundId, competition.id);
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
      const council = currentCompetition.councilRequired;
      const meta = await tx.round.findUniqueOrThrow({
        where: { id: roundId },
        select: { councilVersion: true, councilState: true, chairId: true },
      });
      if (council) {
        if (meta.councilVersion !== body.councilVersion || meta.councilState === "PENDING_APPROVAL")
          throw new ApiError("CONFLICT", {
            hint: "Dự thảo đã đổi hoặc đang chờ duyệt. Tải lại trước khi sửa.",
          });
        if (meta.chairId === principal.userId) throw new ApiError("FORBIDDEN");
        const exceptions = validateCouncilSelection(
          ranked.map(({ teamId, rank }) => ({
            teamId,
            rank,
            outcome: byTeam.get(teamId)!.outcome,
            medal: byTeam.get(teamId)!.medal,
          })),
          isFinalRound,
          body.councilReason,
        );
        await deps.audit(tx, {
          actorId: principal.userId,
          actorRole,
          action: "COUNCIL_DRAFT_SAVED",
          targetType: "ROUND",
          targetId: roundId,
          reason: body.councilReason ?? null,
          afterData: {
            version: meta.councilVersion + 1,
            exceptions,
            decisions: body.results.map((r) => [r.teamId, r.outcome, r.medal ?? null]),
          },
          correlationId: toAuditCorrelationId(correlationId),
          createdAt: now,
        });
      }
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
          awardTitle: choice.medal
            ? RANKED_AWARD_TITLES[choice.medal]
            : (choice.awardTitle ?? null),
          medal: choice.outcome === "AWARDED" ? (choice.medal ?? null) : null,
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
          actorRole,
          action: "RESULT_TIE_DECIDED",
          targetType: "ROUND",
          targetId: roundId,
          reason,
          afterData: { orderedTeamIds },
          correlationId: toAuditCorrelationId(correlationId),
          createdAt: now,
        });
      }

      await tx.round.update({
        where: { id: roundId },
        data: {
          stagedScoringDigest: digest,
          ...(council
            ? {
                draftAuthorId: principal.userId,
                councilVersion: { increment: 1 },
                councilState: "DRAFT",
                approvedAt: null,
                approvedDigest: null,
                returnReason: null,
                councilReason: body.councilReason || null,
              }
            : {}),
        },
      });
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
      return { data: saved, ...(council ? { councilVersion: meta.councilVersion + 1 } : {}) };
    });
    return Response.json(data, { headers: privateHeaders });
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
        select: { stagedScoringDigest: true, resultsPublishAt: true, resultsPublishedAt: true },
      });
      const isPublished = round.resultsPublishedAt !== null;
      const rows = await tx.competitionResult.findMany({
        where: {
          roundId,
          competitionId: competition.id,
          status: isPublished ? "PUBLISHED" : "STAGED",
        },
        orderBy: [{ team: { name: "asc" } }, { teamId: "asc" }],
        select: {
          id: true,
          teamId: true,
          outcome: true,
          awardTitle: true,
          medal: true,
          publicSummary: true,
          councilComment: true,
          team: { select: { name: true } },
        },
      });

      // Vòng đã công bố không còn dự thảo nào để lệch điểm.
      let stale = !isPublished && rows.length > 0;
      if (stale && round.stagedScoringDigest) {
        try {
          const current = await loadRoundRankings(tx, roundId, competition.id);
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
          council: await councilSummaryFor(tx, roundId),
          stale,
          publishAt: round.resultsPublishAt?.toISOString() ?? null,
          publishedAt: round.resultsPublishedAt?.toISOString() ?? null,
          publicLayer: rows.flatMap(
            ({ teamId, team, outcome, awardTitle, medal, publicSummary }) =>
              outcome === "AWARDED" || outcome === "ADVANCED"
                ? [{ teamId, teamName: team.name, outcome, awardTitle, medal, publicSummary }]
                : [],
          ),
          privateLayer: rows.map(
            ({ id, teamId, team, outcome, awardTitle, medal, councilComment }) => ({
              resultId: id,
              teamId,
              teamName: team.name,
              outcome,
              awardTitle,
              medal,
              councilComment,
            }),
          ),
        },
        { headers: privateHeaders },
      );
    });
  };
}
