// Vai trò Ban Tổ Chức theo từng cuộc thi (B10, N14, QT2, ADR-44, T-435).
import type { Prisma } from "./generated/prisma/client";

export type OrganizerRoleLock = "SHARE" | "UPDATE";

/** Vai trò còn hiệu lực của một người, đọc sau khi đã khóa dòng; `null` là không có hoặc đã thu hồi. */
export interface LockedCompetitionOrganizerRoles {
  readonly unitRole: string | null;
  readonly competitionRole: string | null;
}

export interface CompetitionOrganizerRef {
  readonly competitionId: string;
  readonly organizerUnitId: string;
  readonly userId: string;
}

/**
 * Khóa rồi đọc vai trò của một người ở đơn vị sở hữu và ở cuộc thi, để việc thu hồi quyền không chen
 * giữa lúc kiểm và lúc ghi. Thứ tự khóa: đơn vị (nếu nơi gọi cần) → thành viên đơn vị → BTC cuộc thi.
 */
export async function lockCompetitionOrganizerRoles(
  tx: Prisma.TransactionClient,
  ref: CompetitionOrganizerRef,
  lock: OrganizerRoleLock = "SHARE",
): Promise<LockedCompetitionOrganizerRoles> {
  const unitRows =
    lock === "SHARE"
      ? await tx.$queryRaw<{ role: string }[]>`
          SELECT role FROM organizer_members
          WHERE organizer_unit_id = ${ref.organizerUnitId}::uuid AND user_id = ${ref.userId}::uuid
            AND revoked_at IS NULL
          FOR SHARE`
      : await tx.$queryRaw<{ role: string }[]>`
          SELECT role FROM organizer_members
          WHERE organizer_unit_id = ${ref.organizerUnitId}::uuid AND user_id = ${ref.userId}::uuid
            AND revoked_at IS NULL
          FOR UPDATE`;
  const competitionRows =
    lock === "SHARE"
      ? await tx.$queryRaw<{ role: string }[]>`
          SELECT role FROM competition_organizers
          WHERE competition_id = ${ref.competitionId}::uuid AND user_id = ${ref.userId}::uuid
            AND revoked_at IS NULL
          FOR SHARE`
      : await tx.$queryRaw<{ role: string }[]>`
          SELECT role FROM competition_organizers
          WHERE competition_id = ${ref.competitionId}::uuid AND user_id = ${ref.userId}::uuid
            AND revoked_at IS NULL
          FOR UPDATE`;
  return {
    unitRole: unitRows[0]?.role ?? null,
    competitionRole: competitionRows[0]?.role ?? null,
  };
}

/**
 * Rời đơn vị thì cũng rời BTC mọi cuộc thi của đơn vị đó. Nếu giữ lại, người đã bị thu hồi vẫn vào được
 * cuộc thi nhờ dòng do migration sao chép. Chủ trì đơn vị cần giữ người thì giao lại từng cuộc thi.
 */
export async function revokeUnitCompetitionRoles(
  tx: Prisma.TransactionClient,
  organizerUnitId: string,
  userId: string,
  now: Date,
): Promise<number> {
  const { count } = await tx.competitionOrganizer.updateMany({
    where: { userId, revokedAt: null, competition: { organizerUnitId } },
    data: { revokedAt: now },
  });
  return count;
}

/** Bị hạ xuống Cộng tác viên đơn vị thì không còn là Chủ trì ở từng cuộc thi của đơn vị. */
export async function demoteUnitCompetitionRoles(
  tx: Prisma.TransactionClient,
  organizerUnitId: string,
  userId: string,
): Promise<number> {
  const { count } = await tx.competitionOrganizer.updateMany({
    where: { userId, role: "LEAD", revokedAt: null, competition: { organizerUnitId } },
    data: { role: "COLLABORATOR" },
  });
  return count;
}

export interface ActiveCompetitionOrganizer {
  readonly userId: string;
  /** Vai trò cao nhất: Chủ trì đơn vị là Chủ trì mọi cuộc thi của đơn vị. */
  readonly role: string;
  readonly accountStatus: string;
}

/**
 * Mọi người đang ở Ban Tổ Chức một cuộc thi: Chủ trì đơn vị sở hữu và người được giao ở cuộc thi. Cộng
 * tác viên đơn vị chưa được giao cuộc thi này không có trong danh sách (T-437).
 */
export async function listCompetitionOrganizers(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  competitionId: string,
): Promise<ActiveCompetitionOrganizer[]> {
  return db.$queryRaw<ActiveCompetitionOrganizer[]>`
    SELECT u.id AS "userId", u.account_status AS "accountStatus",
           CASE WHEN bool_or(o.role = 'LEAD') THEN 'LEAD' ELSE 'COLLABORATOR' END AS role
    FROM (
      SELECT m.user_id, m.role FROM organizer_members m
      JOIN competitions c ON c.organizer_unit_id = m.organizer_unit_id
      WHERE c.id = ${competitionId}::uuid AND m.role = 'LEAD' AND m.revoked_at IS NULL
      UNION ALL
      SELECT user_id, role FROM competition_organizers
      WHERE competition_id = ${competitionId}::uuid AND revoked_at IS NULL
        AND role IN ('LEAD', 'COLLABORATOR')
    ) o
    JOIN users u ON u.id = o.user_id
    GROUP BY u.id, u.account_status
    ORDER BY u.id`;
}
