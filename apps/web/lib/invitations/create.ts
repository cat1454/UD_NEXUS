import { ApiError, NO_SCOPED_GRANTS, assertUnitNotSuspended } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { getPrisma } from "@/lib/db";
import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { requireConsent } from "@/lib/auth/consents";
import { isUniqueViolation } from "@/lib/prisma-errors";
import {
  assertResendAllowed,
  closePendingInvitation,
  issueOrganizerInvitation,
} from "@/lib/unit-invitations/issue";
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
          select: { status: true, suspendedAt: true },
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
        assertUnitNotSuspended(unit?.suspendedAt ?? null);

        const membership = await tx.organizerMember.findFirst({
          where: {
            organizerUnitId: params.unitId,
            user: {
              OR: [
                { email: { equals: body.email, mode: "insensitive" } },
                { schoolEmail: { equals: body.email, mode: "insensitive" } },
              ],
            },
          },
          select: { userId: true },
        });
        if (membership !== null) throw new ApiError("CONFLICT");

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
        if (pending !== null) {
          assertResendAllowed(pending, lockedNow);
          await closePendingInvitation(tx, pending, session.user.id, lockedNow);
        }
        const { id: invitationId, expiresAt } = await issueOrganizerInvitation(tx, {
          unitId: params.unitId,
          email: body.email,
          role: body.role,
          invitedById: session.user.id,
          now: lockedNow,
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
      if (isUniqueViolation(error)) throw new ApiError("CONFLICT");
      throw new ApiError("INTERNAL_ERROR");
    }
  };
}
