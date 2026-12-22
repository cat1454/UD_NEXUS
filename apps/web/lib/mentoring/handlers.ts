import { ApiError, assertAccess, ORGANIZER_MEMBER_ROLES, type Principal } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import { upcomingMentorBookingWhere } from "./bookings";
import type { configureRoundMentoringEndpoint, listCompetitionMentorsEndpoint } from "./endpoints";

export interface MentoringHandlersDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly principal: (prisma: PrismaClient, request: Request, now: Date) => Promise<Principal>;
}

export const mentoringHandlersDeps: MentoringHandlersDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  principal: async (prisma, request, now) =>
    (await requirePrincipal(prisma, request, now)).principal,
};

function principalWithCurrentUnitRole(
  principal: Principal,
  unitId: string,
  role: string | null,
): Principal {
  const activeRole = ORGANIZER_MEMBER_ROLES.find((candidate) => candidate === role);
  return {
    ...principal,
    grants: {
      ...principal.grants,
      organizerUnits: [
        ...principal.grants.organizerUnits.filter((grant) => grant.organizerUnitId !== unitId),
        ...(activeRole === undefined ? [] : [{ organizerUnitId: unitId, role: activeRole }]),
      ],
    },
  };
}

export function createConfigureRoundMentoringHandler(
  deps: MentoringHandlersDeps,
): ApiHandler<typeof configureRoundMentoringEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const principal = await deps.principal(prisma, request, deps.now());

    const updated = await prisma.$transaction(async (tx) => {
      const scope = await tx.round.findUnique({
        where: { id: params.roundId },
        select: { competitionId: true },
      });
      if (scope === null) throw new ApiError("NOT_FOUND");

      // Same lock order as round/judging writes: competition -> unit -> member -> round.
      const competition = await lockJudgingCompetition(tx, scope.competitionId);
      await tx.$queryRaw`
        SELECT id FROM organizer_units WHERE id = ${competition.organizerUnitId}::uuid FOR UPDATE
      `;
      await tx.$queryRaw`
        SELECT user_id FROM organizer_members
        WHERE organizer_unit_id = ${competition.organizerUnitId}::uuid
          AND user_id = ${principal.userId}::uuid
        FOR UPDATE
      `;
      const membership = await tx.organizerMember.findUnique({
        where: {
          organizerUnitId_userId: {
            organizerUnitId: competition.organizerUnitId,
            userId: principal.userId,
          },
        },
        select: { role: true, revokedAt: true },
      });
      const currentRole = membership?.revokedAt === null ? membership.role : null;
      assertAccess(
        principalWithCurrentUnitRole(principal, competition.organizerUnitId, currentRole),
        {
          scope: "organizerUnit",
          organizerUnitId: competition.organizerUnitId,
          roles: ["LEAD", "COLLABORATOR"],
        },
      );

      const lockedRound = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM rounds
        WHERE id = ${params.roundId}::uuid
          AND competition_id = ${competition.id}::uuid
        FOR UPDATE
      `;
      if (lockedRound.length !== 1) throw new ApiError("NOT_FOUND");

      const before = await tx.round.findUniqueOrThrow({
        where: { id: params.roundId },
        select: { mentoringEnabled: true, mentorSessionsPerTeam: true },
      });
      const nextMaxSessions = body.enabled ? (body.maxSessionsPerTeam ?? null) : null;
      const saved = await tx.round.update({
        where: { id: params.roundId },
        data: {
          mentoringEnabled: body.enabled,
          mentorSessionsPerTeam: nextMaxSessions,
        },
        select: { id: true, mentoringEnabled: true, mentorSessionsPerTeam: true },
      });

      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: currentRole,
        action: "ROUND_MENTORING_UPDATED",
        targetType: "ROUND",
        targetId: saved.id,
        beforeData: {
          mentoringEnabled: before.mentoringEnabled,
          mentorSessionsPerTeam: before.mentorSessionsPerTeam,
        },
        afterData: {
          mentoringEnabled: saved.mentoringEnabled,
          mentorSessionsPerTeam: saved.mentorSessionsPerTeam,
        },
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: deps.now(),
      });

      return {
        roundId: saved.id,
        mentoringEnabled: saved.mentoringEnabled,
        maxSessionsPerTeam: saved.mentorSessionsPerTeam,
      };
    });

    return Response.json(updated, { headers: { "cache-control": "private, no-store" } });
  };
}

export function createListCompetitionMentorsHandler(
  deps: MentoringHandlersDeps,
): ApiHandler<typeof listCompetitionMentorsEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const principal = await deps.principal(prisma, request, now);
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
      where: { kind: "MENTOR", competitionId: competition.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        status: true,
        expiresAt: true,
        acceptedById: true,
        acceptedBy: { select: { fullName: true } },
      },
    });
    const mentorIds = [
      ...new Set(invitations.flatMap((row) => (row.acceptedById ? [row.acceptedById] : []))),
    ];
    const upcomingBookings =
      mentorIds.length === 0
        ? []
        : await prisma.mentorBooking.findMany({
            where: upcomingMentorBookingWhere(competition.id, mentorIds, now),
            select: { slot: { select: { mentorId: true } } },
          });
    const upcomingCounts = new Map<string, number>();
    for (const booking of upcomingBookings) {
      const mentorId = booking.slot.mentorId;
      upcomingCounts.set(mentorId, (upcomingCounts.get(mentorId) ?? 0) + 1);
    }

    return Response.json(
      invitations.map((invitation) => {
        const mentorId = invitation.acceptedById;
        return {
          invitationId: invitation.id,
          mentorId,
          name: invitation.acceptedBy?.fullName ?? null,
          invitationStatus:
            invitation.status === "PENDING" && invitation.expiresAt <= now
              ? "EXPIRED"
              : invitation.status,
          upcomingBookingCount: mentorId ? (upcomingCounts.get(mentorId) ?? 0) : 0,
        };
      }),
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}
