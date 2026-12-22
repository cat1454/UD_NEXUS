// Truy vấn quyền theo phạm vi dùng chung cho Web (Route Handler) và Realtime (Socket.IO), T-029.
// Chỉ đọc dữ liệu; quyết định cho phép hay từ chối nằm ở `decideAccess` của @ud-nexus/core. Giữ một
// truy vấn duy nhất để hai app không lệch điều kiện "còn hiệu lực" (ví dụ quên `revoked_at IS NULL`).
import type { PrismaClient } from "./client";

export interface OrganizerUnitGrantRow {
  readonly organizerUnitId: string;
  readonly role: string;
}

export interface CompetitionOrganizerGrantRow {
  readonly competitionId: string;
  readonly role: string;
}

/** Cùng hình dạng với `AccessGrants` của @ud-nexus/core; db không phụ thuộc core nên khai báo lại. */
export interface ScopedAccessGrants {
  readonly organizerUnits: readonly OrganizerUnitGrantRow[];
  readonly competitionOrganizers: readonly CompetitionOrganizerGrantRow[];
  readonly judgeCompetitionIds: readonly string[];
  readonly mentorCompetitionIds: readonly string[];
}

/**
 * Quyền theo phạm vi còn hiệu lực của người dùng: thành viên BTC chưa thu hồi (QT2), không xét trạng
 * thái duyệt của đơn vị (API-78 cho thành viên đơn vị NEEDS_INFO sửa hồ sơ; endpoint cần đơn vị đã
 * duyệt tự trả UNIT_NOT_APPROVED). Giám khảo, Cố vấn theo cuộc thi lấy từ lời mời JUDGE/MENTOR có
 * `status = 'ACCEPTED'` và `accepted_by_id = userId`; lời mời REVOKED là đã bị rút (D21). T-061 bổ sung
 * JUDGE; T-092 bổ sung MENTOR.
 */
export async function findAccessGrants(
  prisma: PrismaClient,
  userId: string,
): Promise<ScopedAccessGrants> {
  const organizerUnits = await prisma.organizerMember.findMany({
    where: { userId, revokedAt: null },
    select: { organizerUnitId: true, role: true },
  });
  const competitionOrganizers = await prisma.competitionOrganizer.findMany({
    where: { userId, revokedAt: null },
    select: { competitionId: true, role: true },
  });
  const competitionInvitations = await prisma.invitation.findMany({
    where: {
      kind: { in: ["JUDGE", "MENTOR"] },
      status: "ACCEPTED",
      acceptedById: userId,
      competitionId: { not: null },
    },
    select: { kind: true, competitionId: true },
  });
  const judgeCompetitionIds = [
    ...new Set(
      competitionInvitations.flatMap((invitation) =>
        invitation.kind === "JUDGE" && invitation.competitionId !== null
          ? [invitation.competitionId]
          : [],
      ),
    ),
  ];
  const mentorCompetitionIds = [
    ...new Set(
      competitionInvitations.flatMap((invitation) =>
        invitation.kind === "MENTOR" && invitation.competitionId !== null
          ? [invitation.competitionId]
          : [],
      ),
    ),
  ];
  return { organizerUnits, competitionOrganizers, judgeCompetitionIds, mentorCompetitionIds };
}
