// Hàm bảo vệ dùng chung cho API của Ban Tổ Chức theo từng cuộc thi (N14, QT2, ADR-44, T-435).
import {
  ApiError,
  NO_SCOPED_GRANTS,
  ORGANIZER_MEMBER_ROLES,
  assertAccess,
  type CompetitionRef,
  type OrganizerMemberRole,
  type Principal,
} from "@ud-nexus/core";
import { lockCompetitionOrganizerRoles, type OrganizerRoleLock, type Prisma } from "@ud-nexus/db";

import type { ActiveSession } from "@/lib/auth/session";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";

import { isAncestorUnitMember } from "./organizer-unit-parent";

export interface CompetitionOrganizerCheck {
  readonly principal: Principal;
  /** Đọc từ CSDL, không lấy `organizerUnitId` từ đầu vào của người gọi. */
  readonly competition: CompetitionRef;
  readonly roles: readonly OrganizerMemberRole[];
  readonly lock?: OrganizerRoleLock;
}

/**
 * Kiểm lại vai trò BTC trong giao dịch, trên dòng đã khóa, nên quyền vừa bị thu hồi không còn dùng được.
 * Ngoài cuộc thi: 404 NOT_FOUND; trong cuộc thi nhưng thiếu vai trò: 403 FORBIDDEN. Trả vai trò cao
 * nhất đang giữ để ghi nhật ký.
 */
export async function assertCompetitionOrganizer(
  tx: Prisma.TransactionClient,
  { principal, competition, roles, lock = "SHARE" }: CompetitionOrganizerCheck,
): Promise<OrganizerMemberRole> {
  const { unitRole, competitionRole } = await lockCompetitionOrganizerRoles(
    tx,
    {
      competitionId: competition.id,
      organizerUnitId: competition.organizerUnitId,
      userId: principal.userId,
    },
    lock,
  );
  const { organizerUnitId, id: competitionId } = competition;
  const current: Principal = {
    ...principal,
    grants: {
      ...principal.grants,
      organizerUnits: unitRole === null ? [] : [{ organizerUnitId, role: unitRole }],
      competitionOrganizers:
        competitionRole === null ? [] : [{ competitionId, role: competitionRole }],
    },
  };
  try {
    assertAccess(current, { scope: "competitionOrganizer", competition, roles });
  } catch (error) {
    // Đơn vị cấp trên đã xem được cuộc thi nên nhận 403, không phải 404 như người ngoài nhánh (ADR-44).
    const isHidden = error instanceof ApiError && error.errorCode === "NOT_FOUND";
    if (isHidden && (await isAncestorUnitMember(tx, principal.userId, organizerUnitId)))
      throw new ApiError("FORBIDDEN");
    throw error;
  }
  return unitRole === "LEAD" || competitionRole === "LEAD" ? "LEAD" : "COLLABORATOR";
}

/** Dùng cho hàm khóa bên dưới: vai trò BTC luôn đọc lại từ CSDL nên không cần tra quyền trước. */
export function organizerPrincipal({ user }: Pick<ActiveSession, "user">): Principal {
  return { userId: user.id, systemRole: user.systemRole, grants: NO_SCOPED_GRANTS };
}

/** Vai trò BTC cao nhất trên dòng đã khóa, `null` khi không thuộc BTC; cho API có cả người ngoài BTC. */
export async function lockCompetitionOrganizerRole(
  tx: Prisma.TransactionClient,
  competition: CompetitionRef,
  userId: string,
): Promise<OrganizerMemberRole | null> {
  const { unitRole, competitionRole } = await lockCompetitionOrganizerRoles(tx, {
    competitionId: competition.id,
    organizerUnitId: competition.organizerUnitId,
    userId,
  });
  if (unitRole === "LEAD") return "LEAD";
  return ORGANIZER_MEMBER_ROLES.find((role) => role === competitionRole) ?? null;
}

export interface LockedOrganizerCompetition extends CompetitionRef {
  readonly unitStatus: string;
  readonly unitSuspendedAt: Date | null;
  readonly role: OrganizerMemberRole;
}

/**
 * Khóa cuộc thi để ghi rồi kiểm vai trò BTC. Thứ tự khóa chung: cuộc thi → đơn vị → thành viên đơn vị →
 * BTC cuộc thi → bản ghi con. Nơi gọi tự kiểm `unitStatus` khi thao tác cần đơn vị đã duyệt.
 */
export async function lockCompetitionForOrganizer(
  tx: Prisma.TransactionClient,
  principal: Principal,
  competitionId: string,
  roles: readonly OrganizerMemberRole[] = ORGANIZER_MEMBER_ROLES,
): Promise<LockedOrganizerCompetition> {
  const competition = await lockJudgingCompetition(tx, competitionId);
  const [unit] = await tx.$queryRaw<{ status: string; suspendedAt: Date | null }[]>`
    SELECT status, suspended_at AS "suspendedAt" FROM organizer_units
    WHERE id = ${competition.organizerUnitId}::uuid FOR UPDATE`;
  if (unit === undefined) throw new ApiError("NOT_FOUND");
  const role = await assertCompetitionOrganizer(tx, {
    principal,
    competition,
    roles,
    lock: "UPDATE",
  });
  return {
    ...competition,
    unitStatus: unit.status,
    unitSuspendedAt: unit.suspendedAt,
    role,
  };
}
