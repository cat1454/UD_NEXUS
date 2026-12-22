// Hàm bảo vệ dùng chung cho API của Ban Tổ Chức theo từng cuộc thi (N14, QT2, ADR-44, T-435).
import {
  assertAccess,
  type CompetitionRef,
  type OrganizerMemberRole,
  type Principal,
} from "@ud-nexus/core";
import { lockCompetitionOrganizerRoles, type OrganizerRoleLock, type Prisma } from "@ud-nexus/db";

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
  assertAccess(current, { scope: "competitionOrganizer", competition, roles });
  return unitRole === "LEAD" || competitionRole === "LEAD" ? "LEAD" : "COLLABORATOR";
}
