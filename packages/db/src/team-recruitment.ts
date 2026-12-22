import type { Prisma } from "./generated/prisma/client";

export interface JoinedMember {
  readonly teamId: string;
  readonly competitionId: string;
  readonly userId: string;
  readonly now: Date;
}

/**
 * Dọn phần tuyển thành viên sau khi một người vào đội đang có (T-423, T-424). Gọi trong giao dịch vừa thêm
 * thành viên, sau khi đã khóa đội.
 */
export async function settleJoinedMember(
  tx: Prisma.TransactionClient,
  { teamId, competitionId, userId, now }: JoinedMember,
): Promise<void> {
  await syncTeamRecruitment(tx, teamId, now);
  await cancelPendingApplications(tx, competitionId, [userId], now);
}

/** Mỗi người một đội trong một cuộc thi, nên vào đội rồi thì các đơn đang chờ khác tự hủy (T-424). */
export async function cancelPendingApplications(
  tx: Prisma.TransactionClient,
  competitionId: string,
  userIds: readonly string[],
  now: Date,
): Promise<void> {
  await tx.teamApplication.updateMany({
    where: { applicantId: { in: [...userIds] }, status: "PENDING", team: { competitionId } },
    data: { status: "CANCELLED", decidedAt: now },
  });
}

/** Đội đầy thì đóng tin; còn chỗ thì số người cần không vượt số chỗ còn lại. */
async function syncTeamRecruitment(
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
