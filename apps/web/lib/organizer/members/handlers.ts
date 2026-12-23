import { ApiError } from "@ud-nexus/core";
import {
  appendOrganizerMemberAudit,
  demoteUnitCompetitionRoles,
  revokeUnitCompetitionRoles,
  type PrismaClient,
} from "@ud-nexus/db";
import { assertUnitLeadIsNotJudge } from "@/lib/access/organizer-judge-separation";
import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { requireSession } from "@/lib/auth/guard";
import { requireConsent } from "@/lib/auth/consents";
import type { updateOrganizerMemberEndpoint, revokeOrganizerMemberEndpoint } from "./endpoints";

const ROLES = ["LEAD", "COLLABORATOR"] as const;

export interface OrganizerMemberMutationDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly session: typeof requireSession;
}

const defaultDeps: OrganizerMemberMutationDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  session: requireSession,
};

async function authenticate(
  dependencies: OrganizerMemberMutationDeps,
  prisma: PrismaClient,
  request: Request,
  now: Date,
) {
  const session = await dependencies.session(prisma, request, now);
  await requireConsent(prisma, session.user.id);
  return session;
}

async function mutateMember(
  input: {
    request: Request;
    params: { unitId: string; userId: string };
    correlationId: string;
    role?: (typeof ROLES)[number];
  },
  revoke: boolean,
  dependencies: OrganizerMemberMutationDeps,
): Promise<Response> {
  const prisma = dependencies.prisma();
  const now = dependencies.now();
  const session = await authenticate(dependencies, prisma, input.request, now);
  try {
    const result = await prisma.$transaction(async (tx) => {
      const unitRows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM organizer_units WHERE id = ${input.params.unitId}::uuid FOR UPDATE
      `;
      if (unitRows.length !== 1) throw new ApiError("NOT_FOUND");
      await tx.$queryRaw`
        SELECT user_id FROM organizer_members WHERE organizer_unit_id = ${input.params.unitId}::uuid
          AND user_id = ${session.user.id}::uuid FOR UPDATE
      `;
      const actor = await tx.organizerMember.findUnique({
        where: {
          organizerUnitId_userId: { organizerUnitId: input.params.unitId, userId: session.user.id },
        },
        select: { role: true, revokedAt: true },
      });
      if (actor === null || actor.revokedAt !== null) throw new ApiError("NOT_FOUND");
      if (actor.role !== "LEAD") throw new ApiError("FORBIDDEN");

      const unit = await tx.organizerUnit.findUnique({
        where: { id: input.params.unitId },
        select: { status: true },
      });
      if (unit?.status !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
      await tx.$queryRaw`
        SELECT user_id FROM organizer_members WHERE organizer_unit_id = ${input.params.unitId}::uuid
          AND user_id = ${input.params.userId}::uuid FOR UPDATE
      `;
      const member = await tx.organizerMember.findUnique({
        where: {
          organizerUnitId_userId: {
            organizerUnitId: input.params.unitId,
            userId: input.params.userId,
          },
        },
      });
      if (
        member === null ||
        member.revokedAt !== null ||
        !ROLES.includes(member.role as (typeof ROLES)[number])
      ) {
        throw new ApiError("NOT_FOUND");
      }
      const changedLead = member.role === "LEAD" && (revoke || input.role === "COLLABORATOR");
      if (changedLead) {
        const leadCount = await tx.organizerMember.count({
          where: { organizerUnitId: input.params.unitId, role: "LEAD", revokedAt: null },
        });
        if (leadCount <= 1) throw new ApiError("CONFLICT");
      }
      if (revoke) {
        await tx.organizerMember.update({
          where: {
            organizerUnitId_userId: {
              organizerUnitId: input.params.unitId,
              userId: input.params.userId,
            },
          },
          data: { revokedAt: now },
        });
        await revokeUnitCompetitionRoles(tx, input.params.unitId, input.params.userId, now);
      } else if (member.role !== input.role) {
        if (input.role === "LEAD") {
          await assertUnitLeadIsNotJudge(tx, input.params.unitId, input.params.userId);
        }
        await tx.organizerMember.update({
          where: {
            organizerUnitId_userId: {
              organizerUnitId: input.params.unitId,
              userId: input.params.userId,
            },
          },
          data: { role: input.role! },
        });
        if (changedLead) {
          await demoteUnitCompetitionRoles(tx, input.params.unitId, input.params.userId);
        }
      } else {
        return {
          organizerUnitId: input.params.unitId,
          userId: input.params.userId,
          role: member.role,
          revokedAt: null,
        };
      }

      const afterRole = revoke ? member.role : input.role!;
      const afterRevokedAt = revoke ? now.toISOString() : null;
      await appendOrganizerMemberAudit(tx, {
        actorId: session.user.id,
        actorRole: "LEAD",
        action: revoke ? "ORGANIZER_MEMBER_REVOKED" : "ORGANIZER_MEMBER_ROLE_CHANGED",
        targetId: input.params.userId,
        correlationId: input.correlationId,
        beforeData: { organizerUnitId: input.params.unitId, role: member.role, revokedAt: null },
        afterData: {
          organizerUnitId: input.params.unitId,
          role: afterRole,
          revokedAt: afterRevokedAt,
        },
        createdAt: now,
      });
      return {
        organizerUnitId: input.params.unitId,
        userId: input.params.userId,
        role: afterRole,
        revokedAt: afterRevokedAt,
      };
    });
    if (revoke) return new Response(null, { status: 204 });
    return Response.json({
      organizerUnitId: result.organizerUnitId,
      userId: result.userId,
      role: result.role,
      revokedAt: result.revokedAt,
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("INTERNAL_ERROR");
  }
}

export function createUpdateOrganizerMemberHandler(
  dependencies: OrganizerMemberMutationDeps = defaultDeps,
): ApiHandler<typeof updateOrganizerMemberEndpoint> {
  return (input) => mutateMember({ ...input, role: input.body.role }, false, dependencies);
}

export function createRevokeOrganizerMemberHandler(
  dependencies: OrganizerMemberMutationDeps = defaultDeps,
): ApiHandler<typeof revokeOrganizerMemberEndpoint> {
  return (input) => mutateMember(input, true, dependencies);
}
