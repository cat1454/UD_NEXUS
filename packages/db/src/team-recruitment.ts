import type { Prisma } from "./generated/prisma/client";

/**
 * Đồng bộ tin tuyển đang mở với sĩ số đội (T-423). Gọi trong giao dịch vừa thêm thành viên, sau khi đã
 * khóa đội: đội đầy thì đóng tin, còn chỗ thì số người cần không vượt số chỗ còn lại.
 */
export async function syncTeamRecruitment(
  tx: Prisma.TransactionClient,
  teamId: string,
  now: Date,
): Promise<void> {
  const recruitment = await tx.teamRecruitment.findFirst({
    where: { teamId, status: "OPEN" },
    select: {
      id: true,
      slots: true,
      team: { select: { competition: { select: { maxTeamSize: true } } } },
    },
  });
  if (recruitment === null) return;

  const memberCount = await tx.teamMember.count({ where: { teamId, leftAt: null } });
  const openSeats = recruitment.team.competition.maxTeamSize - memberCount;
  if (openSeats <= 0) {
    await tx.teamRecruitment.update({
      where: { id: recruitment.id },
      data: { status: "CLOSED", closedReason: "TEAM_FULL", closedAt: now },
    });
  } else if (recruitment.slots > openSeats) {
    await tx.teamRecruitment.update({
      where: { id: recruitment.id },
      data: { slots: openSeats },
    });
  }
}
