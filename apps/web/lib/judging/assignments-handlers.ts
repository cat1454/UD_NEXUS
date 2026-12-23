import { ApiError, assertAccess, pageMeta, toSkipTake, type Principal } from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { requirePrincipal } from "@/lib/auth/guard";

import type { listRoundJudgeAssignmentsEndpoint } from "./assignments-endpoints";

export interface ListRoundJudgeAssignmentsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly principal: (prisma: PrismaClient, request: Request, now: Date) => Promise<Principal>;
}

export const listRoundJudgeAssignmentsDeps: ListRoundJudgeAssignmentsDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  principal: async (prisma, request, now) =>
    (await requirePrincipal(prisma, request, now)).principal,
};

const assignmentSelect = {
  id: true,
  submissionId: true,
  status: true,
  dueAt: true,
  submission: { select: { teamId: true, team: { select: { name: true } } } },
  judge: { select: { id: true, fullName: true } },
  score: { select: { id: true, status: true } },
} as const satisfies Prisma.JudgeAssignmentSelect;

type SelectedAssignment = Prisma.JudgeAssignmentGetPayload<{ select: typeof assignmentSelect }>;

export function createListRoundJudgeAssignmentsHandler(
  deps: ListRoundJudgeAssignmentsDeps,
): ApiHandler<typeof listRoundJudgeAssignmentsEndpoint> {
  return async ({ params, query, request }) => {
    const prisma = deps.prisma();
    const principal = await deps.principal(prisma, request, deps.now());
    const round = await prisma.round.findUnique({
      where: { id: params.roundId },
      select: { id: true, competitionId: true },
    });
    if (round === null) throw new ApiError("NOT_FOUND");
    const competition = await prisma.competition.findUnique({
      where: { id: round.competitionId },
      select: { id: true, organizerUnitId: true },
    });
    if (competition === null) throw new ApiError("NOT_FOUND");
    assertAccess(principal, {
      scope: "competitionOrganizer",
      competition,
      roles: ["LEAD", "COLLABORATOR"],
    });

    const where: Prisma.JudgeAssignmentWhereInput = {
      competitionId: competition.id,
      roundId: round.id,
      submission: {
        roundId: round.id,
        team: { competitionId: competition.id },
      },
      ...(query.status === undefined ? {} : { status: query.status }),
    };
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await prisma.$transaction([
      prisma.judgeAssignment.findMany({
        where,
        select: assignmentSelect,
        orderBy: [{ assignedAt: "asc" }, { id: "asc" }],
        skip,
        take,
      }),
      prisma.judgeAssignment.count({ where }),
    ]);

    return Response.json({
      data: rows.map(serializeAssignment),
      meta: pageMeta(query, total),
    });
  };
}

function serializeAssignment(row: SelectedAssignment) {
  return {
    assignmentId: row.id,
    submissionId: row.submissionId,
    teamId: row.submission.teamId,
    teamName: row.submission.team.name,
    judgeId: row.judge.id,
    judgeName: row.judge.fullName,
    status: row.status as "ASSIGNED" | "IN_PROGRESS" | "LOCKED" | "REPLACED",
    dueAt: row.dueAt?.toISOString() ?? null,
    scoreId: row.score?.id ?? null,
    scoreStatus: (row.score?.status as "DRAFT" | "LOCKED" | "UNLOCKED" | undefined) ?? null,
  };
}
