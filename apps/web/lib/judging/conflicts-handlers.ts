import { ApiError, assertAccess, type Principal } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { requirePrincipal } from "@/lib/auth/guard";

import type { getJudgeConflictsEndpoint } from "./conflicts-endpoints";

export type JudgePrincipalReader = (
  prisma: PrismaClient,
  request: Request,
  now: Date,
) => Promise<Principal>;

export interface GetJudgeConflictsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly principal: JudgePrincipalReader;
}

export const getJudgeConflictsDeps: GetJudgeConflictsDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  principal: async (prisma, request, now) =>
    (await requirePrincipal(prisma, request, now)).principal,
};

export function createGetJudgeConflictsHandler(
  deps: GetJudgeConflictsDeps,
): ApiHandler<typeof getJudgeConflictsEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const principal = await deps.principal(prisma, request, deps.now());
    const competition = await prisma.competition.findUnique({
      where: { id: params.competitionId },
      select: { id: true, organizerUnitId: true },
    });
    if (competition === null) throw new ApiError("NOT_FOUND");

    assertAccess(principal, {
      scope: "competition",
      competition,
      roles: ["JUDGE"],
    });

    const [conflicts, teams] = await Promise.all([
      prisma.judgeConflict.findMany({
        where: { competitionId: competition.id, judgeId: principal.userId },
        orderBy: [{ declaredAt: "asc" }, { id: "asc" }],
        select: { teamId: true, faculty: true, kind: true, reason: true },
      }),
      prisma.team.findMany({
        where: { competitionId: competition.id },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true },
      }),
    ]);

    return Response.json(
      {
        conflicts,
        teams: teams.map((team) => ({ teamId: team.id, name: team.name })),
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}
