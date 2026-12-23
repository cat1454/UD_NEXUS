// Cuộc thi nhìn từ một người trong Ban tổ chức, cho các trang máy chủ (B10, QT2, ADR-44, T-439). Chỉ để
// quyết định hiện nút nào; API vẫn tự kiểm quyền ở mọi thao tác.
import type { OrganizerMemberRole } from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

export interface ViewerCompetition {
  readonly title: string;
  readonly isUnitApproved: boolean;
  readonly leadCount: number;
  /** Chủ trì đơn vị cũng là Chủ trì của mọi cuộc thi thuộc đơn vị. */
  readonly role: OrganizerMemberRole;
}

/** `null`: không có cuộc thi, hoặc người xem không ở trong Ban tổ chức của cuộc thi đó. */
export async function findViewerCompetition(
  prisma: PrismaClient,
  userId: string,
  competitionId: string,
): Promise<ViewerCompetition | null> {
  const competition = await prisma.competition.findUnique({
    where: { id: competitionId },
    select: {
      title: true,
      organizers: { where: { revokedAt: null }, select: { userId: true, role: true } },
      organizerUnit: {
        select: {
          status: true,
          members: { where: { userId, revokedAt: null, role: "LEAD" }, select: { userId: true } },
        },
      },
    },
  });
  if (competition === null) return null;
  const assigned = competition.organizers.find((organizer) => organizer.userId === userId);
  const isLead = competition.organizerUnit.members.length > 0 || assigned?.role === "LEAD";
  if (!isLead && assigned === undefined) return null;
  return {
    title: competition.title,
    isUnitApproved: competition.organizerUnit.status === "APPROVED",
    leadCount: competition.organizers.filter(({ role }) => role === "LEAD").length,
    role: isLead ? "LEAD" : "COLLABORATOR",
  };
}

/** Chủ trì đơn vị thấy mọi cuộc thi của đơn vị; người khác chỉ thấy cuộc thi được giao (T-436). */
export function managedCompetitionsWhere(userId: string): Prisma.CompetitionWhereInput {
  return {
    OR: [
      { organizerUnit: { members: { some: { userId, role: "LEAD", revokedAt: null } } } },
      { organizers: { some: { userId, revokedAt: null } } },
    ],
  };
}
