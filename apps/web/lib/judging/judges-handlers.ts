import { ApiError, assertAccess, type Principal } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { requirePrincipal } from "@/lib/auth/guard";
import type { listCompetitionJudgesEndpoint } from "./judges-endpoints";

export interface ListCompetitionJudgesDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly principal: (prisma: PrismaClient, request: Request, now: Date) => Promise<Principal>;
}

export const listCompetitionJudgesDeps: ListCompetitionJudgesDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  principal: async (prisma, request, now) =>
    (await requirePrincipal(prisma, request, now)).principal,
};

const ACTIVE_ASSIGNMENT_STATUSES = ["ASSIGNED", "IN_PROGRESS", "LOCKED"] as const;

export function createListCompetitionJudgesHandler(
  deps: ListCompetitionJudgesDeps,
): ApiHandler<typeof listCompetitionJudgesEndpoint> {
  return async ({ request, params }) => {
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
      roles: ["LEAD", "COLLABORATOR"],
    });

    const invitations = await prisma.invitation.findMany({
      where: { kind: "JUDGE", competitionId: competition.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        status: true,
        expiresAt: true,
        coiDeclaredAt: true,
        acceptedById: true,
        acceptedBy: { select: { fullName: true } },
      },
    });
    const judgeIds = [
      ...new Set(invitations.flatMap((row) => (row.acceptedById ? [row.acceptedById] : []))),
    ];
    const [conflicts, assignments] =
      judgeIds.length === 0
        ? [[], []]
        : await Promise.all([
            prisma.judgeConflict.findMany({
              where: { competitionId: competition.id, judgeId: { in: judgeIds } },
              select: { judgeId: true, teamId: true, faculty: true },
            }),
            prisma.judgeAssignment.findMany({
              where: {
                competitionId: competition.id,
                judgeId: { in: judgeIds },
                status: { in: [...ACTIVE_ASSIGNMENT_STATUSES] },
              },
              select: { judgeId: true },
            }),
          ]);

    const conflictTeams = new Map<string, Set<string>>();
    const conflictFaculties = new Map<string, Set<string>>();
    for (const conflict of conflicts) {
      if (conflict.teamId !== null) {
        const teams = conflictTeams.get(conflict.judgeId) ?? new Set<string>();
        teams.add(conflict.teamId);
        conflictTeams.set(conflict.judgeId, teams);
      }
      if (conflict.faculty !== null) {
        const faculties = conflictFaculties.get(conflict.judgeId) ?? new Set<string>();
        faculties.add(conflict.faculty);
        conflictFaculties.set(conflict.judgeId, faculties);
      }
    }
    // T-062 owns the persisted review decisions; in T-061 no faculty match can be
    // inferred from unverified member data, so every team requires manual review.
    const teamsForFacultyReview =
      conflictFaculties.size === 0
        ? []
        : await prisma.team.findMany({
            where: { competitionId: competition.id },
            orderBy: [{ name: "asc" }, { id: "asc" }],
            select: { id: true },
          });
    const assignmentCounts = new Map<string, number>();
    for (const assignment of assignments) {
      assignmentCounts.set(assignment.judgeId, (assignmentCounts.get(assignment.judgeId) ?? 0) + 1);
    }
    const now = deps.now();
    return Response.json(
      invitations.map((invitation) => {
        const judgeId = invitation.acceptedById;
        return {
          invitationId: invitation.id,
          judgeId,
          name: invitation.acceptedBy?.fullName ?? null,
          invitationStatus:
            invitation.status === "PENDING" && invitation.expiresAt <= now
              ? "EXPIRED"
              : invitation.status,
          coiDeclared: invitation.coiDeclaredAt !== null,
          conflictTeamIds: judgeId ? [...(conflictTeams.get(judgeId) ?? [])] : [],
          conflictFaculties: judgeId ? [...(conflictFaculties.get(judgeId) ?? [])].sort() : [],
          facultyReviews:
            judgeId && conflictFaculties.has(judgeId)
              ? teamsForFacultyReview.map((team) => ({
                  teamId: team.id,
                  status: "PENDING_REVIEW" as const,
                }))
              : [],
          assignmentCount: judgeId ? (assignmentCounts.get(judgeId) ?? 0) : 0,
        };
      }),
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}
