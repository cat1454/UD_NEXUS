import {
  ApiError,
  assertAccess,
  NO_SCOPED_GRANTS,
  assertOrganizerResubmission,
  isConsentRequired,
  pageMeta,
  toSkipTake,
  ORGANIZER_MEMBER_ROLES,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";
import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { OrganizerUnitDeps } from "./deps";
import type {
  createOrganizerUnitEndpoint,
  listOrganizerUnitsEndpoint,
  updateOrganizerUnitEndpoint,
} from "./endpoints";

const select = {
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
} as const satisfies Prisma.OrganizerUnitSelect;
type Unit = Prisma.OrganizerUnitGetPayload<{ select: typeof select }>;
const serialize = (unit: Unit, role: string) => ({
  ...unit,
  role,
  createdAt: unit.createdAt.toISOString(),
  reviewedAt: unit.reviewedAt?.toISOString() ?? null,
});

async function authenticate(deps: OrganizerUnitDeps, request: Request) {
  const prisma = deps.prisma();
  const session = await requireSession(prisma, request, deps.now());
  const consents = await prisma.consentRecord.findMany({
    where: { userId: session.user.id },
    select: { purpose: true, policyVersion: true, withdrawnAt: true },
  });
  if (isConsentRequired(consents)) throw new ApiError("CONSENT_REQUIRED");
  return { prisma, session };
}

async function lockUniversity(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM universities WHERE id = ${id}::uuid FOR KEY SHARE`;
  if (rows.length === 0)
    throw new ApiError("NOT_FOUND", {
      message: "Không tìm thấy trường thành viên.",
      hint: "Chọn trường từ danh sách /api/v1/universities.",
    });
}

function mutationError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002" &&
    "meta" in error &&
    JSON.stringify(error.meta).includes("ux_organizer_units_university_name")
  ) {
    throw new ApiError("CONFLICT", {
      message: "Tên đơn vị đã được sử dụng trong trường này.",
      hint: "Chọn tên khác hoặc kiểm tra danh sách đơn vị của bạn.",
    });
  }
  // Không đưa payload Prisma chứa hồ sơ cá nhân vào response hoặc cause được ghi log.
  throw new ApiError("INTERNAL_ERROR");
}

export function createCreateOrganizerUnitHandler(
  deps: OrganizerUnitDeps,
): ApiHandler<typeof createOrganizerUnitEndpoint> {
  return async ({ request, body }) => {
    const { prisma, session } = await authenticate(deps, request);
    try {
      const unit = await prisma.$transaction(async (tx) => {
        await lockUniversity(tx, body.universityId);
        return tx.organizerUnit.create({
          data: {
            ...body,
            status: "PENDING",
            contactUserId: session.user.id,
            members: {
              create: { userId: session.user.id, addedById: session.user.id, role: "LEAD" },
            },
          },
          select,
        });
      });
      return Response.json(serialize(unit, "LEAD"), { status: 201 });
    } catch (error) {
      return mutationError(error);
    }
  };
}

export function createListOrganizerUnitsHandler(
  deps: OrganizerUnitDeps,
): ApiHandler<typeof listOrganizerUnitsEndpoint> {
  return async ({ request, query }) => {
    const { prisma, session } = await authenticate(deps, request);
    const membership = { userId: session.user.id, revokedAt: null };
    const where = { members: { some: membership } };
    const result = await prisma.$transaction(
      async (tx) => {
        const data = await tx.organizerUnit.findMany({
          where,
          ...toSkipTake(query),
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: { ...select, members: { where: membership, select: { role: true } } },
        });
        const total = await tx.organizerUnit.count({ where });
        return {
          data: data.map(({ members, ...unit }) => serialize(unit, members[0]!.role)),
          meta: pageMeta(query, total),
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
    return Response.json(result);
  };
}

export function createUpdateOrganizerUnitHandler(
  deps: OrganizerUnitDeps,
): ApiHandler<typeof updateOrganizerUnitEndpoint> {
  return async ({ request, params, body }) => {
    const { prisma, session } = await authenticate(deps, request);
    try {
      const result = await prisma.$transaction(async (tx) => {
        // Khóa unit trước member để xếp hàng với thẩm định và thu hồi quyền.
        await tx.$queryRaw`SELECT id FROM organizer_units WHERE id = ${params.unitId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT user_id FROM organizer_members WHERE organizer_unit_id = ${params.unitId}::uuid AND user_id = ${session.user.id}::uuid FOR UPDATE`;
        const member = await tx.organizerMember.findUnique({
          where: {
            organizerUnitId_userId: { organizerUnitId: params.unitId, userId: session.user.id },
          },
        });
        const role = ORGANIZER_MEMBER_ROLES.find((value) => value === member?.role);
        assertAccess(
          {
            userId: session.user.id,
            systemRole: session.user.systemRole,
            grants: {
              ...NO_SCOPED_GRANTS,
              organizerUnits:
                member?.revokedAt === null && role
                  ? [{ organizerUnitId: params.unitId, role }]
                  : [],
            },
          },
          { scope: "organizerUnit", organizerUnitId: params.unitId, roles: ORGANIZER_MEMBER_ROLES },
        );
        const current = await tx.organizerUnit.findUniqueOrThrow({
          where: { id: params.unitId },
          select,
        });
        assertOrganizerResubmission(current.status, body.evidenceUrl ?? current.evidenceUrl);
        if (body.universityId !== undefined) await lockUniversity(tx, body.universityId);
        const updated = await tx.organizerUnit.updateMany({
          where: { id: params.unitId, status: "NEEDS_INFO" },
          data: { ...body, status: "PENDING" },
        });
        if (updated.count !== 1) throw new ApiError("CONFLICT");
        const unit = await tx.organizerUnit.findUniqueOrThrow({
          where: { id: params.unitId },
          select,
        });
        return serialize(unit, role!);
      });
      return Response.json(result);
    } catch (error) {
      return mutationError(error);
    }
  };
}
