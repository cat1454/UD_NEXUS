import { pageMeta, toSkipTake, unitUniversity } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import { attachParentUnit } from "@/lib/access/organizer-unit-parent";

import type { AdminOrganizerUnitDeps } from "./deps";
import type {
  attachParentUnitEndpoint,
  listAdminOrganizerUnitsEndpoint,
  reviewAdminOrganizerUnitEndpoint,
} from "./endpoints";
import { reviewOrganizerUnit } from "./review";

const SELECT = {
  id: true,
  universityId: true,
  name: true,
  unitType: true,
  contactName: true,
  contactEmail: true,
  evidenceUrl: true,
  status: true,
  reviewNote: true,
  reviewedAt: true,
  createdAt: true,
  submittedAt: true,
  university: { select: { id: true, code: true, name: true } },
  parent: { select: { id: true, name: true } },
} as const satisfies Prisma.OrganizerUnitSelect;
type AdminUnitRow = Prisma.OrganizerUnitGetPayload<{ select: typeof SELECT }>;

function serialize({ parent, university, ...row }: AdminUnitRow) {
  return {
    ...row,
    university: unitUniversity(university),
    parentUnit: parent,
    createdAt: row.createdAt.toISOString(),
    submittedAt: row.submittedAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  };
}

export function createListAdminOrganizerUnitsHandler(
  deps: Pick<AdminOrganizerUnitDeps, "prisma" | "now">,
): ApiHandler<typeof listAdminOrganizerUnitsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());
    const where: Prisma.OrganizerUnitWhereInput = {
      ...(query.status === undefined ? {} : { status: query.status }),
      ...(query.universityId === undefined ? {} : { universityId: query.universityId }),
    };
    const { skip, take } = toSkipTake(query);
    const [rows, total] = await prisma.$transaction([
      prisma.organizerUnit.findMany({
        where,
        select: SELECT,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip,
        take,
      }),
      prisma.organizerUnit.count({ where }),
    ]);
    return Response.json({
      data: rows.map(serialize),
      meta: pageMeta(query, total),
    });
  };
}

export function createReviewAdminOrganizerUnitHandler(
  deps: AdminOrganizerUnitDeps,
): ApiHandler<typeof reviewAdminOrganizerUnitEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireAdminSession(prisma, request, now);
    const updated = await prisma.$transaction(async (tx) => {
      await reviewOrganizerUnit(
        tx,
        deps,
        { userId: session.user.id, systemRole: session.user.systemRole, parentUnitId: null },
        {
          unitId: params.unitId,
          decision: body.decision,
          reason: body.reason,
          correlationId,
        },
        now,
      );
      return tx.organizerUnit.findUniqueOrThrow({
        where: { id: params.unitId },
        select: SELECT,
      });
    });

    return Response.json(serialize(updated));
  };
}

export function createAttachParentUnitHandler(
  deps: Pick<AdminOrganizerUnitDeps, "prisma" | "now">,
): ApiHandler<typeof attachParentUnitEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireAdminSession(prisma, request, now);
    const unit = await prisma.$transaction(async (tx) => {
      await attachParentUnit(tx, params.unitId, body.parentUnitId);
      await appendAuditLog(tx, {
        actorId: session.user.id,
        actorRole: session.user.systemRole,
        action: "ORGANIZER_UNIT_PARENT_ATTACHED",
        targetType: "ORGANIZER_UNIT",
        targetId: params.unitId,
        correlationId: toAuditCorrelationId(correlationId),
        beforeData: { parentUnitId: null },
        afterData: { parentUnitId: body.parentUnitId },
        createdAt: now,
      });
      return tx.organizerUnit.findUniqueOrThrow({ where: { id: params.unitId }, select: SELECT });
    });
    return Response.json(serialize(unit));
  };
}
