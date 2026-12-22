import { ApiError } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { requireSession } from "@/lib/auth/guard";

import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import { upcomingMentorBookingWhere } from "@/lib/mentoring/bookings";
import type { revokeJudgeInvitationEndpoint } from "./revoke-endpoint";

export interface RevokeJudgeInvitationDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly session: typeof requireSession;
}

export const revokeJudgeInvitationDeps: RevokeJudgeInvitationDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  session: requireSession,
};

export function createRevokeJudgeInvitationHandler(
  deps: RevokeJudgeInvitationDeps,
): ApiHandler<typeof revokeJudgeInvitationEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const session = await deps.session(prisma, request, deps.now());
    const actorId = session.user.id;
    const result = await prisma.$transaction(async (tx) => {
      const competition = await lockJudgingCompetition(tx, params.competitionId);
      await tx.$queryRaw`
        SELECT id FROM organizer_units WHERE id = ${competition.organizerUnitId}::uuid FOR UPDATE
      `;
      await tx.$queryRaw`
        SELECT user_id FROM organizer_members
        WHERE organizer_unit_id = ${competition.organizerUnitId}::uuid
          AND user_id = ${actorId}::uuid FOR UPDATE
      `;
      const membership = await tx.organizerMember.findUnique({
        where: {
          organizerUnitId_userId: { organizerUnitId: competition.organizerUnitId, userId: actorId },
        },
      });
      if (
        !membership ||
        membership.revokedAt !== null ||
        (membership.role !== "LEAD" && membership.role !== "COLLABORATOR")
      ) {
        throw new ApiError("NOT_FOUND");
      }

      await tx.$queryRaw`
        SELECT id FROM invitations
        WHERE id = ${params.invitationId}::uuid AND competition_id = ${competition.id}::uuid
          AND kind IN ('JUDGE', 'MENTOR') FOR UPDATE
      `;
      const invitation = await tx.invitation.findFirst({
        where: {
          id: params.invitationId,
          competitionId: competition.id,
          kind: { in: ["JUDGE", "MENTOR"] },
        },
      });
      if (!invitation) throw new ApiError("NOT_FOUND");
      const now = deps.now();
      if (
        (invitation.status !== "PENDING" && invitation.status !== "ACCEPTED") ||
        (invitation.status === "PENDING" && invitation.expiresAt <= now)
      ) {
        throw new ApiError("CONFLICT");
      }
      if (invitation.status === "ACCEPTED") {
        const inviteeId = invitation.acceptedById;
        if (!inviteeId) throw new ApiError("CONFLICT");
        if (invitation.kind === "JUDGE") {
          const active = await tx.judgeAssignment.count({
            where: {
              competitionId: competition.id,
              judgeId: inviteeId,
              status: { in: ["ASSIGNED", "IN_PROGRESS"] },
            },
          });
          if (active > 0) throw new ApiError("CONFLICT");
          await appendAuditLog(tx, {
            actorId,
            actorRole: membership.role,
            action: "JUDGE_REMOVED",
            targetType: "INVITATION",
            targetId: invitation.id,
            reason: body.reason,
            beforeData: { status: "ACCEPTED", competitionId: competition.id, judgeId: inviteeId },
            afterData: { status: "REVOKED", competitionId: competition.id, judgeId: inviteeId },
            correlationId: toAuditCorrelationId(correlationId),
            createdAt: now,
          });
        } else {
          const upcomingBookings = await tx.mentorBooking.count({
            where: upcomingMentorBookingWhere(competition.id, inviteeId, now),
          });
          if (upcomingBookings > 0) throw new ApiError("CONFLICT");
          // Cancel unbooked slots of this mentor in this competition within the same transaction.
          const cancelledSlots = await tx.mentorSlot.updateMany({
            where: {
              competitionId: competition.id,
              mentorId: inviteeId,
              isCancelled: false,
              bookings: { none: { status: { in: ["BOOKED", "DONE"] } } },
            },
            data: { isCancelled: true },
          });
          await appendAuditLog(tx, {
            actorId,
            actorRole: membership.role,
            action: "MENTOR_REMOVED",
            targetType: "INVITATION",
            targetId: invitation.id,
            reason: body.reason,
            beforeData: { status: "ACCEPTED", competitionId: competition.id, mentorId: inviteeId },
            afterData: {
              status: "REVOKED",
              competitionId: competition.id,
              mentorId: inviteeId,
              cancelledSlotCount: cancelledSlots.count,
            },
            correlationId: toAuditCorrelationId(correlationId),
            createdAt: now,
          });
        }
      }
      await tx.invitation.update({
        where: { id: invitation.id },
        data: { status: "REVOKED", revokedAt: now, revokedById: actorId },
      });
      return { invitationId: invitation.id, status: "REVOKED" as const };
    });
    return Response.json(result, { headers: { "cache-control": "private, no-store" } });
  };
}
