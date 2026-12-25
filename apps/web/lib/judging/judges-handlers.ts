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
      scope: "competitionOrganizer",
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
        facultyReviewVersion: true,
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
              select: { judgeId: true, status: true },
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
            select: {
              id: true,
              members: {
                where: { leftAt: null },
                orderBy: { id: "asc" },
                select: { id: true },
              },
            },
          });
    const currentReviewVersions = invitations.flatMap((invitation) =>
      invitation.acceptedById && invitation.facultyReviewVersion
        ? [{ judgeId: invitation.acceptedById, version: invitation.facultyReviewVersion }]
        : [],
    );
    const reviews =
      currentReviewVersions.length === 0 || teamsForFacultyReview.length === 0
        ? []
        : await prisma.judgeFacultyReview.findMany({
            where: {
              competitionId: competition.id,
              judgeId: { in: [...new Set(currentReviewVersions.map((item) => item.judgeId))] },
              teamId: { in: teamsForFacultyReview.map((team) => team.id) },
              facultyReviewVersion: {
                in: [...new Set(currentReviewVersions.map((item) => item.version))],
              },
            },
            orderBy: [{ reviewedAt: "desc" }, { id: "desc" }],
          });
    const openAssignmentCounts = new Map<string, number>();
    for (const { judgeId, status } of assignments) {
      if (status === "LOCKED") continue;
      openAssignmentCounts.set(judgeId, (openAssignmentCounts.get(judgeId) ?? 0) + 1);
    }
    const assignmentCounts = new Map<string, number>();
    for (const assignment of assignments) {
      assignmentCounts.set(assignment.judgeId, (assignmentCounts.get(assignment.judgeId) ?? 0) + 1);
    }
    const reviewByPair = new Map<string, (typeof reviews)[number]>();
    for (const review of reviews) {
      const version = currentReviewVersions.find(
        (item) => item.judgeId === review.judgeId && item.version === review.facultyReviewVersion,
      );
      if (version === undefined) continue;
      const key = `${review.judgeId}:${review.teamId}`;
      if (!reviewByPair.has(key)) reviewByPair.set(key, review);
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
              ? teamsForFacultyReview.map((team) => {
                  const review = reviewByPair.get(`${judgeId}:${team.id}`);
                  const currentRoster = team.members.map((member) => member.id.toLowerCase());
                  const reviewedRoster =
                    review?.rosterMemberIds.map((id) => id.toLowerCase()) ?? [];
                  const current =
                    review !== undefined &&
                    reviewedRoster.length === currentRoster.length &&
                    reviewedRoster.every((id, index) => id === currentRoster[index]);
                  return {
                    teamId: team.id,
                    status: current ? review.status : ("PENDING_REVIEW" as const),
                    reviewedAt: current ? review.reviewedAt.toISOString() : null,
                    reviewedById: current ? review.reviewedById : null,
                    reason: current ? review.reason : null,
                    evidence: current ? review.evidence : null,
                    reviewedMemberCount: current ? review.reviewedMemberIds.length : null,
                  };
                })
              : [],
          assignmentCount: judgeId ? (assignmentCounts.get(judgeId) ?? 0) : 0,
          openAssignmentCount: judgeId ? (openAssignmentCounts.get(judgeId) ?? 0) : 0,
        };
      }),
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}
