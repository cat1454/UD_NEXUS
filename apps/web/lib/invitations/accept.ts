import { createHash } from "node:crypto";
import { ApiError, isConsentRequired } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { getPrisma } from "@/lib/db";
import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { acceptOrganizerInvitationEndpoint } from "./endpoints";

export interface AcceptInvitationDeps {
  prisma: () => PrismaClient;
  now: () => Date;
  session: (prisma: PrismaClient, request: Request, now: Date) => ReturnType<typeof requireSession>;
}

export const acceptInvitationDeps: AcceptInvitationDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  session: requireSession,
};

function invitationInvalid(): never {
  throw new ApiError("INVITATION_INVALID");
}

function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

async function requireConsent(prisma: PrismaClient, userId: string): Promise<void> {
  const records = await prisma.consentRecord.findMany({
    where: { userId },
    select: { purpose: true, policyVersion: true, withdrawnAt: true },
  });
  if (isConsentRequired(records)) throw new ApiError("CONSENT_REQUIRED");
}

export function createAcceptOrganizerInvitationHandler(
  deps: AcceptInvitationDeps,
): ApiHandler<typeof acceptOrganizerInvitationEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await deps.session(prisma, request, now);
    await requireConsent(prisma, session.user.id);
    const tokenHash = hashInvitationToken(params.token);
    const invitationRef = await prisma.invitation.findUnique({
      where: { tokenHash },
      select: { id: true, organizerUnitId: true, competitionId: true, kind: true },
    });
    const organizerUnitId = invitationRef?.organizerUnitId;
    const competitionId = invitationRef?.competitionId;
    if (
      invitationRef === null ||
      (invitationRef.kind === "ORGANIZER_MEMBER" &&
        (organizerUnitId === null || organizerUnitId === undefined)) ||
      ((invitationRef.kind === "JUDGE" || invitationRef.kind === "MENTOR") &&
        (competitionId === null || competitionId === undefined)) ||
      (invitationRef.kind !== "ORGANIZER_MEMBER" &&
        invitationRef.kind !== "JUDGE" &&
        invitationRef.kind !== "MENTOR")
    ) {
      invitationInvalid();
    }

    try {
      await prisma.$transaction(async (tx) => {
        if (invitationRef.kind === "ORGANIZER_MEMBER") {
          const unitRows = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM organizer_units WHERE id = ${organizerUnitId}::uuid FOR UPDATE
          `;
          if (unitRows.length !== 1) invitationInvalid();
        } else {
          const competitionRows = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM competitions WHERE id = ${competitionId}::uuid FOR UPDATE
          `;
          if (competitionRows.length !== 1) invitationInvalid();
        }

        await tx.$queryRaw`
          SELECT id FROM invitations WHERE id = ${invitationRef.id}::uuid FOR UPDATE
        `;
        const invitation = await tx.invitation.findUnique({ where: { id: invitationRef.id } });
        const caller = await tx.user.findUnique({
          where: { id: session.user.id },
          select: { email: true, schoolEmail: true },
        });
        const claimTime = deps.now();
        if (
          invitation === null ||
          invitation.tokenHash !== tokenHash ||
          invitation.kind !== invitationRef.kind ||
          (invitation.kind === "ORGANIZER_MEMBER" &&
            (invitation.organizerUnitId !== organizerUnitId ||
              invitation.competitionId !== null)) ||
          ((invitation.kind === "JUDGE" || invitation.kind === "MENTOR") &&
            (invitation.competitionId !== competitionId || invitation.organizerUnitId !== null)) ||
          invitation.status !== "PENDING" ||
          invitation.revokedAt !== null ||
          invitation.expiresAt <= claimTime ||
          (invitation.email !== caller?.email.toLowerCase() &&
            invitation.email !== caller?.schoolEmail?.toLowerCase()) ||
          (invitation.kind === "ORGANIZER_MEMBER" &&
            invitation.memberRole !== "LEAD" &&
            invitation.memberRole !== "COLLABORATOR")
        ) {
          invitationInvalid();
        }
        const invitedUnitId = invitation.organizerUnitId;
        const memberRole = invitation.memberRole;
        if (invitation.kind === "ORGANIZER_MEMBER") {
          if (invitedUnitId === null || (memberRole !== "LEAD" && memberRole !== "COLLABORATOR")) {
            invitationInvalid();
          }
          const unit = await tx.organizerUnit.findUnique({
            where: { id: invitedUnitId },
            select: { status: true },
          });
          if (unit?.status !== "APPROVED") invitationInvalid();

          await tx.$queryRaw`
            SELECT user_id FROM organizer_members
            WHERE organizer_unit_id = ${invitedUnitId}::uuid
              AND user_id = ${session.user.id}::uuid
            FOR UPDATE
          `;
          const existingMember = await tx.organizerMember.findUnique({
            where: {
              organizerUnitId_userId: {
                organizerUnitId: invitedUnitId,
                userId: session.user.id,
              },
            },
          });
          if (existingMember !== null) invitationInvalid();
        }

        const claimed = await tx.invitation.updateMany({
          where: {
            id: invitation.id,
            tokenHash,
            status: "PENDING",
            expiresAt: { gt: claimTime },
            revokedAt: null,
          },
          data: { status: "ACCEPTED", acceptedById: session.user.id, acceptedAt: claimTime },
        });
        if (claimed.count !== 1) invitationInvalid();

        if (invitation.kind === "ORGANIZER_MEMBER") {
          if (invitedUnitId === null || (memberRole !== "LEAD" && memberRole !== "COLLABORATOR")) {
            invitationInvalid();
          }
          await tx.organizerMember.create({
            data: {
              organizerUnitId: invitedUnitId,
              userId: session.user.id,
              addedById: invitation.invitedById,
              role: memberRole,
            },
          });
        }
      });
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (isPrismaUniqueViolation(error)) invitationInvalid();
      // Prisma errors can include query values; do not expose them as response details or log causes.
      throw new ApiError("INTERNAL_ERROR");
    }
    return Response.json({ accepted: true });
  };
}

function isPrismaUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
