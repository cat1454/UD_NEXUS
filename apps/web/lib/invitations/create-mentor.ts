import { createHash, randomBytes } from "node:crypto";
import { ApiError, isConsentRequired, NO_SCOPED_GRANTS } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { getPrisma } from "@/lib/db";
import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { createUuidV7 } from "./credentials";
import { assertCanInviteMentor, duplicateMentorInvite } from "./create-mentor-contract";
import type { createMentorInvitationsEndpoint } from "./create-mentor-contract";

export interface CreateMentorInvitationsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly session: typeof requireSession;
}

export const createMentorInvitationsDeps: CreateMentorInvitationsDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  session: requireSession,
};

async function requireConsent(prisma: PrismaClient, userId: string): Promise<void> {
  const records = await prisma.consentRecord.findMany({
    where: { userId },
    select: { purpose: true, policyVersion: true, withdrawnAt: true },
  });
  if (isConsentRequired(records)) throw new ApiError("CONSENT_REQUIRED");
}

export function createMentorInvitationsHandler(
  deps: CreateMentorInvitationsDeps,
): ApiHandler<typeof createMentorInvitationsEndpoint> {
  return async ({ request, params, body }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await deps.session(prisma, request, now);
    await requireConsent(prisma, session.user.id);

    try {
      const invitations = await prisma.$transaction(async (tx) => {
        const competitionRows = await tx.$queryRaw<{ id: string; organizer_unit_id: string }[]>`
          SELECT id, organizer_unit_id FROM competitions
          WHERE id = ${params.competitionId}::uuid FOR UPDATE
        `;
        const competition = competitionRows[0];
        if (!competition) throw new ApiError("NOT_FOUND");

        const unitRows = await tx.$queryRaw<{ id: string; status: string }[]>`
          SELECT id, status FROM organizer_units
          WHERE id = ${competition.organizer_unit_id}::uuid FOR UPDATE
        `;
        const unit = unitRows[0];
        if (!unit || unit.status !== "APPROVED") throw new ApiError("NOT_FOUND");

        await tx.$queryRaw`
          SELECT user_id FROM organizer_members
          WHERE organizer_unit_id = ${unit.id}::uuid AND user_id = ${session.user.id}::uuid
          FOR UPDATE
        `;
        const membership = await tx.organizerMember.findUnique({
          where: {
            organizerUnitId_userId: { organizerUnitId: unit.id, userId: session.user.id },
          },
          select: { role: true, revokedAt: true },
        });
        const organizerUnits =
          membership?.revokedAt === null &&
          (membership.role === "LEAD" || membership.role === "COLLABORATOR")
            ? [{ organizerUnitId: unit.id, role: membership.role }]
            : [];
        assertCanInviteMentor(
          {
            userId: session.user.id,
            systemRole: session.user.systemRole,
            grants: { ...NO_SCOPED_GRANTS, organizerUnits },
          },
          { id: competition.id, organizerUnitId: unit.id },
        );

        const created = [];
        for (const email of body.emails) {
          const lockedNow = deps.now();
          const pending = await tx.invitation.findFirst({
            where: {
              kind: "MENTOR",
              competitionId: competition.id,
              email,
              status: "PENDING",
            },
            select: { id: true, expiresAt: true, createdAt: true },
          });
          if (
            pending !== null &&
            pending.expiresAt > lockedNow &&
            lockedNow.getTime() - pending.createdAt.getTime() < 60_000
          ) {
            duplicateMentorInvite();
          }
          if (pending !== null) {
            await tx.invitation.updateMany({
              where: { id: pending.id, status: "PENDING" },
              data:
                pending.expiresAt <= lockedNow
                  ? { status: "EXPIRED" }
                  : { status: "REVOKED", revokedAt: lockedNow, revokedById: session.user.id },
            });
          }

          const invitationId = createUuidV7(lockedNow);
          const placeholderHash = createHash("sha256").update(randomBytes(32)).digest("hex");
          const expiresAt = new Date(lockedNow.getTime() + 7 * 24 * 60 * 60 * 1000);
          await tx.invitation.create({
            data: {
              id: invitationId,
              kind: "MENTOR",
              competitionId: competition.id,
              organizerUnitId: null,
              email,
              memberRole: null,
              tokenHash: placeholderHash,
              status: "PENDING",
              expiresAt,
              invitedById: session.user.id,
              createdAt: lockedNow,
            },
          });
          await tx.outboxEvent.create({
            data: {
              aggregateType: "INVITATION",
              aggregateId: invitationId,
              eventType: "SEND_MENTOR_INVITATION",
              payload: { invitationId },
              idempotencyKey: `send-mentor-invitation:${invitationId}`,
            },
          });
          created.push({
            invitationId,
            kind: "MENTOR" as const,
            competitionId: competition.id,
            status: "PENDING" as const,
            deliveryStatus: "PENDING" as const,
            expiresAt: expiresAt.toISOString(),
          });
        }
        return created;
      });
      return Response.json({ invitations }, { status: 201 });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (isPrismaUniqueViolation(error)) throw new ApiError("CONFLICT");
      throw new ApiError("INTERNAL_ERROR");
    }
  };
}

function isPrismaUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
