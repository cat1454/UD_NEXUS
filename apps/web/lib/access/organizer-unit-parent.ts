// Đơn vị quản lý trực tiếp trong cây đơn vị (B10, N14, ADR-44, ADR-55).
import {
  ApiError,
  assertParentUnit,
  isManagingUnitType,
  parentUnitTypeOf,
  type UnitScope,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

interface ParentRow {
  readonly unitType: string;
  readonly universityId: string | null;
  readonly status: string;
  readonly suspendedAt: Date | null;
}

/** Khóa cấp trên để trạng thái duyệt không đổi trong lúc ghi, rồi kiểm nhánh, trường và trạng thái. */
export async function assertSelectableParent(
  tx: Prisma.TransactionClient,
  unit: UnitScope,
  parentUnitId: string,
): Promise<void> {
  const [parent] = await tx.$queryRaw<ParentRow[]>`
    SELECT unit_type AS "unitType", university_id AS "universityId", status,
      suspended_at AS "suspendedAt"
    FROM organizer_units WHERE id = ${parentUnitId}::uuid FOR SHARE`;
  if (parent === undefined)
    throw new ApiError("NOT_FOUND", {
      message: "Không tìm thấy đơn vị quản lý.",
      hint: "Chọn đơn vị quản lý trong danh sách.",
    });
  assertParentUnit(unit, parent);
  if (parent.suspendedAt !== null)
    throw new ApiError("CONFLICT", {
      message: "Đơn vị quản lý đang bị tạm dừng.",
      hint: "Chọn đơn vị quản lý khác hoặc chờ đơn vị này được mở lại.",
    });
}

/** `unitId` nằm bên dưới `ancestorId`, ở bất kỳ cấp nào. */
export async function isDescendantUnit(
  tx: Prisma.TransactionClient,
  unitId: string,
  ancestorId: string,
): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ found: boolean }[]>`
    WITH RECURSIVE ancestors AS (
      SELECT parent_id AS id FROM organizer_units WHERE id = ${unitId}::uuid
      UNION
      SELECT u.parent_id FROM organizer_units u JOIN ancestors a ON u.id = a.id
    )
    SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = ${ancestorId}::uuid) AS found`;
  return row?.found === true;
}

/** Chỉ gắn lần đầu. Khóa chung cho cả cây vì hai lượt gắn A→B và B→A cùng lúc sẽ tạo vòng lặp. */
export async function attachParentUnit(
  tx: Prisma.TransactionClient,
  unitId: string,
  parentUnitId: string,
  now: Date,
): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext('organizer_unit_tree'))`;
  await tx.$queryRaw`SELECT id FROM organizer_units WHERE id = ${unitId}::uuid FOR UPDATE`;
  const unit = await tx.organizerUnit.findUnique({
    where: { id: unitId },
    select: { unitType: true, universityId: true, parentId: true, status: true },
  });
  if (unit === null) throw new ApiError("NOT_FOUND");
  if (unit.parentId !== null)
    throw new ApiError("CONFLICT", {
      message: "Đơn vị đã có đơn vị quản lý trực tiếp.",
      hint: "Hệ thống chưa hỗ trợ chuyển sang đơn vị quản lý khác.",
    });
  if (unit.status === "REJECTED")
    throw new ApiError("CONFLICT", { message: "Hồ sơ đơn vị đã bị từ chối." });
  await assertSelectableParent(tx, unit, parentUnitId);
  if (parentUnitId === unitId || (await isDescendantUnit(tx, parentUnitId, unitId)))
    throw new ApiError("CONFLICT", {
      message: "Không thể chọn đơn vị cấp dưới làm đơn vị quản lý.",
      hint: "Chọn một đơn vị không nằm bên dưới đơn vị này.",
    });
  await tx.organizerUnit.update({
    where: { id: unitId },
    data: {
      parentId: parentUnitId,
      // Cấp trên mới chưa từng thấy hồ sơ này, nên hạn duyệt tính từ lúc gắn.
      ...(unit.status === "PENDING" ? { submittedAt: now } : {}),
    },
  });
}

/** Danh sách theo đúng quy tắc của `assertParentUnit`. */
export async function findParentUnitCandidates(
  prisma: PrismaClient,
  { unitType, universityId }: UnitScope,
) {
  const parentType = parentUnitTypeOf(unitType);
  const canUseUdnLevel = isManagingUnitType(unitType);
  if (parentType === null || (!canUseUdnLevel && universityId === null)) return [];
  return prisma.organizerUnit.findMany({
    where: {
      status: "APPROVED",
      suspendedAt: null,
      unitType: parentType,
      OR: canUseUdnLevel ? [{ universityId }, { universityId: null }] : [{ universityId }],
    },
    select: { id: true, name: true, unitType: true, universityId: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
}

/** Thành viên đơn vị cấp trên, ở bất kỳ cấp nào, được xem cuộc thi và số liệu của đơn vị bên dưới. */
export async function isAncestorUnitMember(
  db: Pick<PrismaClient, "$queryRaw">,
  userId: string,
  unitId: string,
): Promise<boolean> {
  const [row] = await db.$queryRaw<{ found: boolean }[]>`
    WITH RECURSIVE ancestors AS (
      SELECT parent_id AS id FROM organizer_units WHERE id = ${unitId}::uuid
      UNION
      SELECT u.parent_id FROM organizer_units u JOIN ancestors a ON u.id = a.id
    )
    SELECT EXISTS (
      SELECT 1 FROM ancestors a
      JOIN organizer_units u ON u.id = a.id AND u.status = 'APPROVED'
      JOIN organizer_members m ON m.organizer_unit_id = u.id
      WHERE m.user_id = ${userId}::uuid AND m.revoked_at IS NULL
    ) AS found`;
  return row?.found === true;
}

/**
 * `unitIds` cùng mọi đơn vị bên dưới, mỗi đơn vị một lần. Cùng quy tắc với `isAncestorUnitMember`:
 * đơn vị chưa được duyệt thì chưa xem được cấp dưới.
 */
export async function findUnitIdsWithDescendants(
  db: Pick<PrismaClient, "$queryRaw">,
  unitIds: readonly string[],
): Promise<string[]> {
  if (unitIds.length === 0) return [];
  const rows = await db.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE descendants AS (
      SELECT c.id FROM organizer_units c
      JOIN organizer_units p ON p.id = c.parent_id AND p.status = 'APPROVED'
      WHERE p.id = ANY(${[...unitIds]}::uuid[])
      UNION
      SELECT c.id FROM organizer_units c JOIN descendants d ON c.parent_id = d.id
    )
    SELECT id::text AS id FROM descendants`;
  return [...new Set([...unitIds, ...rows.map(({ id }) => id)])];
}
