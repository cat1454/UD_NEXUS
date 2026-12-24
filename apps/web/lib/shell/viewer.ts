import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";

import { findActiveSession, touchSession } from "@/lib/auth/session";
import { roleWhere } from "@/lib/research/read-scope";

/** Quyền hiển thị do máy chủ xác định; client chỉ dùng để dựng điều hướng. */
export interface Viewer {
  system: string;
  suspended: boolean;
  organizer: boolean;
  judge: boolean;
  mentor: boolean;
  advisor: boolean;
  researchUnit: boolean;
  displayName?: string;
}

// Chỉ chuyển cờ hiển thị sang client, không chuyển token hay danh sách ID theo phạm vi.
export async function loadShellContext(
  prisma: PrismaClient,
  token: string,
  now: Date,
): Promise<{ viewer: Viewer; userId: string } | null> {
  const found = await findActiveSession(prisma, token, now);
  if (!found || found.user.anonymizedAt !== null) return null;
  const session = await touchSession(prisma, found, now);
  if (!session) return null;
  const suspended = session.user.accountStatus === "SUSPENDED";
  const grants = suspended ? null : await findAccessGrants(prisma, session.userId);
  const isUnitMember = !!grants?.organizerUnits.length;
  // Người được mời thẳng vào một cuộc thi không thuộc đơn vị nhưng vẫn cần không gian BTC (T-439).
  const isOrganizer = isUnitMember || !!grants?.competitionOrganizers.length;
  const isStaff = !suspended && session.user.systemRole === "STAFF";
  // Mọi cán bộ, giảng viên đều có khu Giảng viên, kể cả khi chưa có đề tài nào (ADR-57). Đơn vị chủ trì
  // vẫn chỉ hiện khi có đề tài đã tới lượt, cùng điều kiện đọc hồ sơ với API-144.
  const researchUnit =
    isUnitMember &&
    (await prisma.researchProject.findFirst({
      where: roleWhere("UNIT_OFFICER", session.userId),
      select: { id: true },
    })) !== null;
  const displayName = session.user.fullName.trim();
  return {
    userId: session.userId,
    viewer: {
      system: session.user.systemRole,
      suspended,
      organizer: isOrganizer,
      judge: !!grants?.judgeCompetitionIds.length,
      mentor: !!grants?.mentorCompetitionIds.length,
      advisor: isStaff,
      researchUnit,
      ...(displayName ? { displayName } : {}),
    },
  };
}
