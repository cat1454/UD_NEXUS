import { ApiError, isConsentRequired } from "@ud-nexus/core";
import { getPrisma } from "@/lib/db";
import { requirePrincipal } from "@/lib/auth/guard";
import { assertAccess } from "@ud-nexus/core";
import type { ApiHandler } from "@/lib/api/route";
import type { listOrganizerMembersEndpoint } from "./endpoints";

export function createListOrganizerMembersHandler(
  deps = { prisma: getPrisma, now: () => new Date() },
): ApiHandler<typeof listOrganizerMembersEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { principal } = await requirePrincipal(prisma, request, now);
    const consents = await prisma.consentRecord.findMany({
      where: { userId: principal.userId },
      select: { purpose: true, policyVersion: true, withdrawnAt: true },
    });
    if (isConsentRequired(consents)) throw new ApiError("CONSENT_REQUIRED");
    assertAccess(principal, {
      scope: "organizerUnit",
      organizerUnitId: params.unitId,
      roles: ["LEAD", "COLLABORATOR"],
    });
    const [members, invitations] = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizer_units WHERE id = ${params.unitId}::uuid FOR UPDATE`;
      const membership = await tx.organizerMember.findUnique({
        where: {
          organizerUnitId_userId: { organizerUnitId: params.unitId, userId: principal.userId },
        },
        select: { revokedAt: true, role: true },
      });
      if (
        !membership ||
        membership.revokedAt ||
        !["LEAD", "COLLABORATOR"].includes(membership.role)
      )
        throw new ApiError("NOT_FOUND");
      return Promise.all([
        tx.organizerMember.findMany({
          where: { organizerUnitId: params.unitId, revokedAt: null },
          select: {
            userId: true,
            role: true,
            createdAt: true,
            user: { select: { fullName: true } },
          },
          orderBy: [{ createdAt: "asc" }, { userId: "asc" }],
        }),
        tx.invitation.findMany({
          where: { organizerUnitId: params.unitId, kind: "ORGANIZER_MEMBER" },
          select: { id: true, email: true, memberRole: true, status: true, expiresAt: true },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        }),
      ]);
    });
    return Response.json({
      members: members.map((m) => ({
        userId: m.userId,
        displayName: m.user.fullName,
        role: m.role,
        createdAt: m.createdAt.toISOString(),
      })),
      invitations: invitations.map((i) => ({
        invitationId: i.id,
        email: i.email,
        role: i.memberRole,
        status: i.status === "PENDING" && i.expiresAt <= now ? "EXPIRED" : i.status,
        expiresAt: i.expiresAt.toISOString(),
      })),
    });
  };
}

export const listOrganizerMembers = createListOrganizerMembersHandler();
