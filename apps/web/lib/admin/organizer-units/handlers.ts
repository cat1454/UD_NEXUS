import { ApiError, pageMeta, toSkipTake, unitUniversity } from "@ud-nexus/core";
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
    const afterStatus =
      body.decision === "APPROVE"
        ? "APPROVED"
        : body.decision === "REJECT"
          ? "REJECTED"
          : "NEEDS_INFO";

    const updated = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizer_units WHERE id = ${params.unitId}::uuid FOR UPDATE`;
      const current = await tx.organizerUnit.findUnique({
        where: { id: params.unitId },
        select: { id: true, status: true, contactUserId: true },
      });
      if (current === null) throw new ApiError("NOT_FOUND");
      const members = await tx.organizerMember.findMany({
        where: { organizerUnitId: params.unitId, revokedAt: null },
        select: { userId: true },
        orderBy: { userId: "asc" },
      });
      // Không ai tự duyệt đơn vị mà mình là đại diện hoặc thành viên (ADR-44).
      if (
        current.contactUserId === session.user.id ||
        members.some(({ userId }) => userId === session.user.id)
      ) {
        throw new ApiError("FORBIDDEN", {
          message: "Bạn là đại diện hoặc thành viên của đơn vị này nên không được thẩm định.",
          hint: "Nhờ một Quản trị viên Đại học Đà Nẵng khác xử lý hồ sơ.",
        });
      }
      if (current.status !== "PENDING") throw new ApiError("CONFLICT");

      const changed = await tx.organizerUnit.updateMany({
        where: { id: params.unitId, status: "PENDING" },
        data: {
          status: afterStatus,
          reviewNote: body.reason ?? null,
          reviewedById: session.user.id,
          reviewedAt: now,
        },
      });
      if (changed.count !== 1) throw new ApiError("CONFLICT");

      const unit = await tx.organizerUnit.findUniqueOrThrow({
        where: { id: params.unitId },
        select: SELECT,
      });
      const audit = await deps.recordAudit(tx, {
        actorId: session.user.id,
        actorRole: session.user.systemRole,
        targetId: params.unitId,
        correlationId,
        decision: body.decision,
        reason: body.reason ?? null,
        beforeStatus: "PENDING",
        afterStatus,
        createdAt: now,
      });
      await deps.notifyReview(tx, {
        unitId: params.unitId,
        auditId: audit.id,
        decision: body.decision,
        recipientIds: [...new Set([current.contactUserId, ...members.map(({ userId }) => userId)])],
        correlationId,
      });
      return unit;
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
