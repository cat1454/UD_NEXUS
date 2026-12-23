// Danh sách, giao, đổi và thu hồi vai trò Ban Tổ Chức của từng cuộc thi (B10, N14, ADR-44, T-438).
import {
  ApiError,
  ORGANIZER_MEMBER_ROLES,
  type OrganizerMemberRole,
  type Principal,
} from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import {
  assertCompetitionOrganizer,
  lockCompetitionForOrganizer,
} from "@/lib/access/competition-organizer";
import { assertNotAssignedJudge } from "@/lib/access/organizer-judge-separation";
import type { ApiHandler } from "@/lib/api/route";
import { requireConsent } from "@/lib/auth/consents";
import { requirePrincipal } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";

import type {
  assignCompetitionOrganizerEndpoint,
  listCompetitionOrganizersEndpoint,
  revokeCompetitionOrganizerEndpoint,
} from "./endpoints";

export interface CompetitionOrganizersDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

const defaultDeps: CompetitionOrganizersDeps = { prisma: getPrisma, now: () => new Date() };

const LAST_LEAD_HINT =
  "Cuộc thi phải còn ít nhất một Chủ trì. Giao vai trò Chủ trì cho người khác trước.";

async function authenticate(
  deps: CompetitionOrganizersDeps,
  request: Request,
): Promise<{ prisma: PrismaClient; principal: Principal; now: Date }> {
  const prisma = deps.prisma();
  const now = deps.now();
  const { principal } = await requirePrincipal(prisma, request, now);
  await requireConsent(prisma, principal.userId);
  return { prisma, principal, now };
}

export function createListCompetitionOrganizersHandler(
  deps: CompetitionOrganizersDeps = defaultDeps,
): ApiHandler<typeof listCompetitionOrganizersEndpoint> {
  return async ({ request, params }) => {
    const { prisma, principal, now } = await authenticate(deps, request);
    const competition = await prisma.competition.findUnique({
      where: { id: params.competitionId },
      select: { id: true, organizerUnitId: true },
    });
    if (competition === null) throw new ApiError("NOT_FOUND");
    const result = await prisma.$transaction(async (tx) => {
      const role = await assertCompetitionOrganizer(tx, {
        principal,
        competition,
        roles: ORGANIZER_MEMBER_ROLES,
      });
      const canManage = role === "LEAD";
      const organizers = await tx.competitionOrganizer.findMany({
        where: { competitionId: competition.id, revokedAt: null },
        select: { userId: true, role: true, createdAt: true, user: { select: { fullName: true } } },
        orderBy: [{ createdAt: "asc" }, { userId: "asc" }],
      });
      const invitations = canManage
        ? await tx.invitation.findMany({
            where: { competitionId: competition.id, kind: "COMPETITION_STAFF" },
            select: { id: true, email: true, memberRole: true, status: true, expiresAt: true },
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          })
        : [];
      return { canManage, organizers, invitations };
    });
    return Response.json({
      canManage: result.canManage,
      organizers: result.organizers.map((row) => ({
        userId: row.userId,
        displayName: row.user.fullName,
        role: row.role,
        createdAt: row.createdAt.toISOString(),
      })),
      invitations: result.invitations.map((row) => ({
        invitationId: row.id,
        email: row.email,
        role: row.memberRole,
        status: row.status === "PENDING" && row.expiresAt <= now ? "EXPIRED" : row.status,
        expiresAt: row.expiresAt.toISOString(),
      })),
    });
  };
}

interface RoleChange {
  readonly competitionId: string;
  readonly userId: string;
  /** `null` là thu hồi. */
  readonly nextRole: OrganizerMemberRole | null;
  readonly correlationId: string;
}

type ActiveRole = { role: string } | null;

/** Dòng cuộc thi đã khóa FOR UPDATE nên hai yêu cầu gỡ Chủ trì cùng lúc phải chạy lần lượt. */
async function assertNotLastLead(
  tx: Prisma.TransactionClient,
  competitionId: string,
): Promise<void> {
  const leads = await tx.competitionOrganizer.count({
    where: { competitionId, role: "LEAD", revokedAt: null },
  });
  if (leads <= 1) throw new ApiError("CONFLICT", { hint: LAST_LEAD_HINT });
}

async function assertUnitMember(
  tx: Prisma.TransactionClient,
  organizerUnitId: string,
  userId: string,
): Promise<void> {
  const rows = await tx.$queryRaw<{ user_id: string }[]>`
    SELECT user_id FROM organizer_members
    WHERE organizer_unit_id = ${organizerUnitId}::uuid AND user_id = ${userId}::uuid
      AND revoked_at IS NULL
    FOR SHARE`;
  if (rows.length === 0) throw new ApiError("NOT_FOUND");
}

async function changeRole(
  tx: Prisma.TransactionClient,
  principal: Principal,
  change: RoleChange,
  now: Date,
): Promise<void> {
  const { competitionId, userId, nextRole } = change;
  const competition = await lockCompetitionForOrganizer(tx, principal, competitionId, ["LEAD"]);
  if (competition.unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");

  const current: ActiveRole = await tx.competitionOrganizer.findFirst({
    where: { competitionId, userId, revokedAt: null },
    select: { role: true },
  });
  if (current === null) {
    if (nextRole === null) throw new ApiError("NOT_FOUND");
    await assertUnitMember(tx, competition.organizerUnitId, userId);
    await assertNotAssignedJudge(tx, competitionId, userId);
  }
  if (current?.role === nextRole) return;
  if (current?.role === "LEAD") await assertNotLastLead(tx, competitionId);

  const where = { competitionId_userId: { competitionId, userId } };
  if (nextRole === null) {
    await tx.competitionOrganizer.update({ where, data: { revokedAt: now } });
  } else {
    await tx.competitionOrganizer.upsert({
      where,
      create: { competitionId, userId, role: nextRole, addedById: principal.userId },
      update: {
        role: nextRole,
        revokedAt: null,
        ...(current === null ? { addedById: principal.userId } : {}),
      },
    });
  }
  await appendAuditLog(tx, {
    actorId: principal.userId,
    actorRole: competition.role,
    action: auditAction(current, nextRole),
    targetType: "COMPETITION_ORGANIZER",
    targetId: userId,
    correlationId: toAuditCorrelationId(change.correlationId),
    beforeData: current === null ? null : { competitionId, role: current.role },
    afterData: { competitionId, role: nextRole },
    createdAt: now,
  });
}

function auditAction(current: ActiveRole, nextRole: OrganizerMemberRole | null): string {
  if (nextRole === null) return "COMPETITION_ORGANIZER_REVOKED";
  return current === null ? "COMPETITION_ORGANIZER_ASSIGNED" : "COMPETITION_ORGANIZER_ROLE_CHANGED";
}

export function createAssignCompetitionOrganizerHandler(
  deps: CompetitionOrganizersDeps = defaultDeps,
): ApiHandler<typeof assignCompetitionOrganizerEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const { prisma, principal, now } = await authenticate(deps, request);
    await prisma.$transaction((tx) =>
      changeRole(tx, principal, { ...params, nextRole: body.role, correlationId }, now),
    );
    return Response.json({ ...params, role: body.role });
  };
}

export function createRevokeCompetitionOrganizerHandler(
  deps: CompetitionOrganizersDeps = defaultDeps,
): ApiHandler<typeof revokeCompetitionOrganizerEndpoint> {
  return async ({ request, params, correlationId }) => {
    const { prisma, principal, now } = await authenticate(deps, request);
    await prisma.$transaction((tx) =>
      changeRole(tx, principal, { ...params, nextRole: null, correlationId }, now),
    );
    return new Response(null, { status: 204 });
  };
}
