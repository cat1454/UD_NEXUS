import {
  ApiError,
  assertAccess,
  NO_SCOPED_GRANTS,
  assertOrganizerResubmission,
  assertSelfRegistered,
  assertUnitScope,
  pageMeta,
  pendingUnitAutoApproveAt,
  toSkipTake,
  ORGANIZER_MEMBER_ROLES,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";
import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { requireConsent } from "@/lib/auth/consents";
import {
  assertSelectableParent,
  findParentUnitCandidates,
} from "@/lib/access/organizer-unit-parent";
import { UNIT_FILES_SELECT, withUnitFiles } from "@/lib/organizer-units/files";
import type { OrganizerUnitDeps } from "./deps";
import type {
  createOrganizerUnitEndpoint,
  listParentUnitCandidatesEndpoint,
  listOrganizerUnitsEndpoint,
  updateOrganizerUnitEndpoint,
} from "./endpoints";
import { bestEffortDelete } from "@/lib/uploads/cleanup";
import { readEvidenceFile } from "./profile-body";

const select = {
  id: true,
  universityId: true,
  parentId: true,
  parent: { select: { id: true, name: true, suspendedAt: true } },
  submittedAt: true,
  name: true,
  unitType: true,
  contactName: true,
  contactEmail: true,
  evidenceUrl: true,
  ...UNIT_FILES_SELECT,
  status: true,
  reviewNote: true,
  reviewedAt: true,
  suspendedAt: true,
  suspendedReason: true,
  createdAt: true,
} as const satisfies Prisma.OrganizerUnitSelect;
type Unit = Prisma.OrganizerUnitGetPayload<{ select: typeof select }>;
const serialize = ({ parentId, parent, ...unit }: Unit, role: string) => ({
  ...withUnitFiles(unit),
  parentUnitId: parentId,
  parentUnit: parent === null ? null : { id: parent.id, name: parent.name },
  autoApproveAt: pendingUnitAutoApproveAt({ ...unit, parent })?.toISOString() ?? null,
  submittedAt: unit.submittedAt.toISOString(),
  role,
  createdAt: unit.createdAt.toISOString(),
  reviewedAt: unit.reviewedAt?.toISOString() ?? null,
  suspendedAt: unit.suspendedAt?.toISOString() ?? null,
});

export async function authenticate(deps: OrganizerUnitDeps, request: Request) {
  const prisma = deps.prisma();
  const session = await requireSession(prisma, request, deps.now());
  await requireConsent(prisma, session.user.id);
  return { prisma, session };
}

async function lockUniversity(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM universities WHERE id = ${id}::uuid FOR KEY SHARE`;
  if (rows.length === 0)
    throw new ApiError("NOT_FOUND", {
      message: "Không tìm thấy trường thành viên.",
      hint: "Chọn trường trong danh sách.",
    });
}

/** Lưu tệp minh chứng trước giao dịch; giao dịch hỏng thì gỡ tệp để không sót tệp mồ côi. */
async function withStoredEvidence<T>(
  deps: OrganizerUnitDeps,
  file: File | undefined,
  operationId: string,
  write: (columns: EvidenceColumns) => Promise<T>,
): Promise<T> {
  if (file === undefined) return write({});
  const { key, name, bytes, contentType } = await readEvidenceFile(file);
  await deps.putObject(key, bytes, contentType);
  try {
    return await write({ evidenceUrl: null, evidenceFileKey: key, evidenceFileName: name });
  } catch (error) {
    await bestEffortDelete(deps.deleteObject, key, "organizer-unit", operationId);
    throw error;
  }
}

type EvidenceColumns = Partial<
  Record<"evidenceUrl" | "evidenceFileKey" | "evidenceFileName", string | null>
>;

function mutationError(error: unknown): never {
  if (error instanceof ApiError) throw error;
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002" &&
    "meta" in error &&
    /ux_organizer_units_(university|udn)_name/.test(JSON.stringify(error.meta))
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
    const { parentUnitId, evidenceFile, ...profile } = body;
    try {
      const create = (evidence: EvidenceColumns) =>
        prisma.$transaction(async (tx) => {
          assertUnitScope(profile);
          if (profile.universityId !== null) await lockUniversity(tx, profile.universityId);
          await assertSelectableParent(tx, profile, parentUnitId);
          return tx.organizerUnit.create({
            data: {
              ...profile,
              ...evidence,
              parentId: parentUnitId,
              status: "PENDING",
              submittedAt: deps.now(),
              contactUserId: session.user.id,
              members: {
                create: { userId: session.user.id, addedById: session.user.id, role: "LEAD" },
              },
            },
            select,
          });
        });
      const unit = await withStoredEvidence(deps, evidenceFile, "API-77", create);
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
    const { parentUnitId, evidenceFile, ...profile } = body;
    try {
      const update = (evidence: EvidenceColumns) =>
        prisma.$transaction(async (tx) => {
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
            {
              scope: "organizerUnit",
              organizerUnitId: params.unitId,
              roles: ORGANIZER_MEMBER_ROLES,
            },
          );
          const current = await tx.organizerUnit.findUniqueOrThrow({
            where: { id: params.unitId },
            select,
          });
          const isReplacingEvidence =
            evidenceFile !== undefined || profile.evidenceUrl !== undefined;
          assertOrganizerResubmission(
            current.status,
            profile.evidenceUrl ?? current.evidenceUrl,
            evidenceFile !== undefined || current.evidenceFileKey !== null,
          );
          const next = {
            unitType: profile.unitType ?? current.unitType,
            universityId:
              profile.universityId === undefined ? current.universityId : profile.universityId,
          };
          const nextParentId = parentUnitId ?? current.parentId;
          assertUnitScope(next);
          assertSelfRegistered(next.unitType, nextParentId);
          if (profile.universityId) await lockUniversity(tx, profile.universityId);
          // Hồ sơ chưa từng được duyệt nên chưa có đơn vị dưới, đổi cấp trên không tạo được vòng lặp.
          // Giữ nguyên cấp trên cũ thì không kiểm lại: CLB thuộc Đoàn trường có từ trước ADR-55.
          const isParentKept =
            nextParentId === current.parentId &&
            next.unitType === current.unitType &&
            next.universityId === current.universityId;
          if (!isParentKept) await assertSelectableParent(tx, next, nextParentId);
          const updated = await tx.organizerUnit.updateMany({
            where: { id: params.unitId, status: "NEEDS_INFO" },
            data: {
              ...profile,
              ...(isReplacingEvidence && { evidenceFileKey: null, evidenceFileName: null }),
              ...evidence,
              parentId: nextParentId,
              status: "PENDING",
              submittedAt: deps.now(),
            },
          });
          if (updated.count !== 1) throw new ApiError("CONFLICT");
          const unit = await tx.organizerUnit.findUniqueOrThrow({
            where: { id: params.unitId },
            select,
          });
          return {
            item: serialize(unit, role!),
            replacedKey: isReplacingEvidence ? current.evidenceFileKey : null,
          };
        });
      const { item, replacedKey } = await withStoredEvidence(
        deps,
        evidenceFile,
        "API-78-PATCH",
        update,
      );
      if (replacedKey !== null) {
        await bestEffortDelete(deps.deleteObject, replacedKey, params.unitId, "API-78-PATCH");
      }
      return Response.json(item);
    } catch (error) {
      return mutationError(error);
    }
  };
}

export function createListParentUnitCandidatesHandler(
  deps: OrganizerUnitDeps,
): ApiHandler<typeof listParentUnitCandidatesEndpoint> {
  return async ({ request, query }) => {
    const { prisma } = await authenticate(deps, request);
    const data = await findParentUnitCandidates(prisma, {
      unitType: query.unitType,
      universityId: query.universityId ?? null,
    });
    return Response.json({ data });
  };
}
