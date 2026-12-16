import { ApiError, isConsentRequired, NO_SCOPED_GRANTS } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { getPrisma } from "@/lib/db";
import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { createHash, randomBytes } from "node:crypto";
import { createUuidV7 } from "./credentials";
import { assertCanInviteOrganizerMember } from "./create-contract";
import type { createOrganizerInvitationEndpoint } from "./create-contract";

export interface CreateOrganizerInvitationDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly session: typeof requireSession;
}

export const createOrganizerInvitationDeps: CreateOrganizerInvitationDeps = {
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

export function createOrganizerInvitationHandler(
  deps: CreateOrganizerInvitationDeps,
): ApiHandler<typeof createOrganizerInvitationEndpoint> {
  return async ({ request, params, body }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await deps.session(prisma, request, now);
    await requireConsent(prisma, session.user.id);
    try {
      const created = await prisma.$transaction(async (tx) => {
        const units = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM organizer_units WHERE id = ${params.unitId}::uuid FOR UPDATE
        `;
        if (units.length !== 1) throw new ApiError("NOT_FOUND");

        await tx.$queryRaw`
          SELECT user_id FROM organizer_members
          WHERE organizer_unit_id = ${params.unitId}::uuid AND user_id = ${session.user.id}::uuid
          FOR UPDATE
        `;
        const unit = await tx.organizerUnit.findUnique({
          where: { id: params.unitId },
          select: { status: true },
        });
        const actorMembership = await tx.organizerMember.findUnique({
          where: {
            organizerUnitId_userId: {
              organizerUnitId: params.unitId,
              userId: session.user.id,
            },
          },
          select: { role: true, revokedAt: true },
        });
        const role =
          actorMembership?.revokedAt === null &&
          (actorMembership.role === "LEAD" || actorMembership.role === "COLLABORATOR")
            ? actorMembership.role
            : null;
        assertCanInviteOrganizerMember(
          {
            userId: session.user.id,
            systemRole: session.user.systemRole,
            grants: {
              ...NO_SCOPED_GRANTS,
              organizerUnits: role ? [{ organizerUnitId: params.unitId, role }] : [],
            },
          },
          params.unitId,
          unit?.status ?? null,
        );

        const existingUser = await tx.user.findFirst({
          where: { email: { equals: body.email, mode: "insensitive" } },
          select: { id: true },
        });
        if (existingUser !== null) {
          const membership = await tx.organizerMember.findUnique({
            where: {
              organizerUnitId_userId: {
                organizerUnitId: params.unitId,
                userId: existingUser.id,
              },
            },
            select: { userId: true },
          });
          if (membership !== null) throw new ApiError("CONFLICT");
        }

        const lockedNow = deps.now();
        const pending = await tx.invitation.findFirst({
          where: {
            kind: "ORGANIZER_MEMBER",
            organizerUnitId: params.unitId,
            email: body.email,
            status: "PENDING",
          },
          select: { id: true, expiresAt: true, createdAt: true },
        });
        if (
          pending !== null &&
          pending.expiresAt > lockedNow &&
          lockedNow.getTime() - pending.createdAt.getTime() < 60_000
        )
          throw new ApiError("CONFLICT");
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
            kind: "ORGANIZER_MEMBER",
            organizerUnitId: params.unitId,
            competitionId: null,
            email: body.email,
            memberRole: body.role,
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
            eventType: "SEND_ORGANIZER_INVITATION",
            payload: { invitationId },
            idempotencyKey: `send-organizer-invitation:${invitationId}`,
          },
        });
        return {
          invitationId,
          kind: "ORGANIZER_MEMBER" as const,
          organizerUnitId: params.unitId,
          role: body.role,
          status: "PENDING" as const,
          deliveryStatus: "PENDING" as const,
          expiresAt: expiresAt.toISOString(),
        };
      });
      return Response.json(created, { status: 201 });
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
