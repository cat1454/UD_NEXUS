// Đơn vị cấp trên xem hàng chờ và duyệt hồ sơ đơn vị trực thuộc (A01, N14, ADR-44, T-432).
import {
  ApiError,
  assertUnitNotSuspended,
  pageMeta,
  pendingUnitAutoApproveAt,
  toSkipTake,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { isDescendantUnit } from "@/lib/access/organizer-unit-parent";
import type { ApiHandler } from "@/lib/api/route";
import { requireConsent } from "@/lib/auth/consents";
import { requireSession } from "@/lib/auth/guard";
import { UNIT_FILES_SELECT, withUnitFiles } from "@/lib/organizer-units/files";

import { defaultChildUnitDeps, type ChildUnitDeps } from "./deps";
import type { listChildUnitsEndpoint, reviewChildUnitEndpoint } from "./endpoints";
import { reviewChildUnit } from "./review";

const SELECT = {
  id: true,
  universityId: true,
  name: true,
  unitType: true,
  contactName: true,
  contactEmail: true,
  evidenceUrl: true,
  ...UNIT_FILES_SELECT,
  status: true,
  reviewNote: true,
  reviewedAt: true,
  submittedAt: true,
  parent: { select: { suspendedAt: true } },
} as const satisfies Prisma.OrganizerUnitSelect;
type ChildUnitRow = Prisma.OrganizerUnitGetPayload<{ select: typeof SELECT }>;

function serialize({ parent, ...row }: ChildUnitRow) {
  return {
    ...withUnitFiles(row),
    autoApproveAt: pendingUnitAutoApproveAt({ ...row, parent })?.toISOString() ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    submittedAt: row.submittedAt.toISOString(),
  };
}

async function authenticate(deps: ChildUnitDeps, request: Request, now: Date) {
  const prisma = deps.prisma();
  const session = await requireSession(prisma, request, now);
  await requireConsent(prisma, session.user.id);
  return { prisma, user: session.user };
}

/** Khóa vai trò và đơn vị để việc thu hồi Chủ trì hoặc tạm dừng không chạy xen giữa lượt duyệt. */
async function assertUnitLead(
  tx: Prisma.TransactionClient,
  unitId: string,
  userId: string,
): Promise<{ readonly suspendedAt: Date | null }> {
  const [member] = await tx.$queryRaw<{ role: string; status: string; suspendedAt: Date | null }[]>`
    SELECT m.role, u.status, u.suspended_at AS "suspendedAt" FROM organizer_members m
    JOIN organizer_units u ON u.id = m.organizer_unit_id
    WHERE m.organizer_unit_id = ${unitId}::uuid AND m.user_id = ${userId}::uuid
      AND m.revoked_at IS NULL
    FOR SHARE OF m, u`;
  if (member === undefined) throw new ApiError("NOT_FOUND");
  if (member.role !== "LEAD") throw new ApiError("FORBIDDEN");
  if (member.status !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
  return member;
}

export function createListChildUnitsHandler(
  deps: ChildUnitDeps = defaultChildUnitDeps,
): ApiHandler<typeof listChildUnitsEndpoint> {
  return async ({ request, params, query }) => {
    const { prisma, user } = await authenticate(deps, request, deps.now());
    const where = {
      parentId: params.unitId,
      ...(query.status === undefined ? {} : { status: query.status }),
    };
    const [rows, total] = await prisma.$transaction(async (tx) => {
      await assertUnitLead(tx, params.unitId, user.id);
      return [
        await tx.organizerUnit.findMany({
          where,
          select: SELECT,
          orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
          ...toSkipTake(query),
        }),
        await tx.organizerUnit.count({ where }),
      ] as const;
    });
    return Response.json({ data: rows.map(serialize), meta: pageMeta(query, total) });
  };
}

export function createReviewChildUnitHandler(
  deps: ChildUnitDeps = defaultChildUnitDeps,
): ApiHandler<typeof reviewChildUnitEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const now = deps.now();
    const { prisma, user } = await authenticate(deps, request, now);
    const { unitId, childUnitId } = params;
    const row = await prisma.$transaction(async (tx) => {
      assertUnitNotSuspended((await assertUnitLead(tx, unitId, user.id)).suspendedAt);
      const child = await tx.organizerUnit.findUnique({
        where: { id: childUnitId },
        select: { parentId: true },
      });
      if (child === null) throw new ApiError("NOT_FOUND");
      if (child.parentId !== unitId) {
        if (!(await isDescendantUnit(tx, childUnitId, unitId))) throw new ApiError("NOT_FOUND");
        throw new ApiError("FORBIDDEN", {
          message: "Chỉ đơn vị quản lý trực tiếp được thẩm định hồ sơ này.",
        });
      }
      await reviewChildUnit(tx, deps.recordReview, {
        unitId: childUnitId,
        parentUnitId: unitId,
        reviewer: user,
        decision: body.decision,
        reason: body.reason,
        correlationId,
        now,
      });
      return tx.organizerUnit.findUniqueOrThrow({ where: { id: childUnitId }, select: SELECT });
    });
    return Response.json(serialize(row));
  };
}
