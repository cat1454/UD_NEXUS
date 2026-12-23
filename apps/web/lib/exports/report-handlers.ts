import { ApiError, ORGANIZER_MEMBER_ROLES, assertAccess, type Principal } from "@ud-nexus/core";
import { type Prisma, type PrismaClient } from "@ud-nexus/db";
import { loadRoundRankings } from "@ud-nexus/results-publisher";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";

import type { exportCompetitionReportEndpoint } from "./report-endpoints";
import { createCompetitionReportWorkbook } from "./report-workbook";

interface ReportDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

export const reportDeps: ReportDeps = { prisma: getPrisma, now: () => new Date() };

type Tx = Prisma.TransactionClient;

async function reportData(
  tx: Tx,
  input: { competitionId: string; roundId: string },
  principal: Principal,
) {
  const competition = await tx.competition.findUnique({
    where: { id: input.competitionId },
    select: { id: true, title: true, organizerUnitId: true },
  });
  if (!competition) throw new ApiError("NOT_FOUND");
  assertAccess(principal, {
    scope: "competitionOrganizer",
    competition,
    roles: ORGANIZER_MEMBER_ROLES,
  });

  const round = await tx.round.findFirst({
    where: { id: input.roundId, competitionId: competition.id },
    select: { id: true, name: true },
  });
  if (!round) throw new ApiError("NOT_FOUND");

  await lockJudgingCompetition(tx, competition.id);
  const ranked = await loadRoundRankings(tx, round.id, competition.id, {
    includeReportDetails: true,
  });
  const rows = ranked.groups.flat().map((item) => {
    const universities = ranked.universities.get(item.teamId) ?? [];
    return {
      teamId: item.teamId,
      teamName: ranked.names.get(item.teamId)!,
      universities: universities.map(({ name }) => name),
      universityIds: universities.map(({ id }) => id),
      isInterSchool: new Set(universities.map(({ id }) => id)).size >= 2,
      criterionAverages: ranked.criterionAverages.get(item.teamId)!,
      averageScore: item.averageScore,
      rank: item.rank,
      tieNeedsDecision: item.tieNeedsDecision,
    };
  });
  return { competition, round, criteria: ranked.criteria.map(({ name }) => name), rows };
}

export function createExportCompetitionReportHandler(deps: ReportDeps = reportDeps) {
  return (async ({ request, params: { competitionId }, query }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const result = await prisma.$transaction((tx) =>
      reportData(tx, { competitionId, roundId: query.roundId }, principal),
    );
    const workbook = createCompetitionReportWorkbook({
      competitionName: result.competition.title,
      roundName: result.round.name,
      criteria: result.criteria,
      rows: result.rows.map(({ universityIds: _ids, ...row }) => row),
    });
    const bytes = await workbook.xlsx.writeBuffer();
    return new Response(new Uint8Array(bytes), {
      headers: {
        "cache-control": "private, no-store",
        "content-disposition": 'attachment; filename="report.xlsx"',
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "x-content-type-options": "nosniff",
      },
    });
  }) satisfies ApiHandler<typeof exportCompetitionReportEndpoint>;
}
