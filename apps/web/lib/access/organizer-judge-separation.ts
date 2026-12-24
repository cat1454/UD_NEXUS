// Người trong Ban Tổ Chức không làm giám khảo cho cuộc thi của mình (QT9, T-430, T-437).
// Nơi gọi đã khóa dòng cuộc thi nên hai chiều dưới đây không chạy chen nhau.
import { ApiError, COMPETITION_PHASE_STATUSES } from "@ud-nexus/core";
import { listCompetitionOrganizers, type Prisma } from "@ud-nexus/db";

type Db = Pick<Prisma.TransactionClient, "$queryRaw">;

export async function competitionOrganizerIds(
  tx: Db,
  competitionId: string,
): Promise<ReadonlySet<string>> {
  const organizers = await listCompetitionOrganizers(tx, competitionId);
  return new Set(organizers.map((organizer) => organizer.userId));
}

/** Chặn khi BTC phân công hoặc thay giám khảo. */
export function assertAssignableJudge(organizerIds: ReadonlySet<string>, judgeId: string): void {
  if (!organizerIds.has(judgeId.toLowerCase())) return;
  throw new ApiError("CONFLICT", {
    message: "Giám khảo này đang ở Ban tổ chức của cuộc thi.",
    hint: "Chọn giám khảo khác, hoặc gỡ người này khỏi Ban tổ chức trước.",
    details: { reason: "JUDGE_IS_ORGANIZER", judgeId },
  });
}

/** Chặn khi một người nhận lời mời làm giám khảo. */
export async function assertInviteeIsNotOrganizer(
  tx: Db,
  competitionId: string,
  userId: string,
): Promise<void> {
  if (!(await competitionOrganizerIds(tx, competitionId)).has(userId)) return;
  throw new ApiError("CONFLICT", {
    message: "Bạn đang ở Ban tổ chức của cuộc thi này nên không làm giám khảo được.",
    hint: "Rời Ban tổ chức của cuộc thi rồi mở lại lời mời.",
  });
}

/** Chặn khi thêm vào BTC một người còn phân công chấm ở chính cuộc thi đó. */
export async function assertNotAssignedJudge(
  tx: Pick<Prisma.TransactionClient, "judgeAssignment">,
  competitionId: string,
  userId: string,
): Promise<void> {
  const assignment = await tx.judgeAssignment.findFirst({
    where: { competitionId, judgeId: userId, status: { not: "REPLACED" } },
    select: { id: true },
  });
  if (assignment === null) return;
  throw new ApiError("CONFLICT", {
    message: "Người này đã được phân công chấm cuộc thi nên không vào Ban tổ chức được.",
    hint: "Chọn người khác cho Ban tổ chức.",
  });
}

/**
 * Chặn khi một người thành Chủ trì đơn vị: vai trò này ở BTC mọi cuộc thi của đơn vị. Cuộc thi đã công bố
 * kết quả không còn việc chấm nên không tính. Nơi gọi đã khóa dòng đơn vị, cùng khóa với lúc phân công.
 */
export async function assertUnitLeadIsNotJudge(
  tx: Pick<Prisma.TransactionClient, "judgeAssignment">,
  organizerUnitId: string,
  userId: string,
): Promise<void> {
  const assignment = await tx.judgeAssignment.findFirst({
    where: {
      judgeId: userId,
      status: { not: "REPLACED" },
      competition: { organizerUnitId, status: { notIn: [...COMPETITION_PHASE_STATUSES.PAST] } },
    },
    select: { id: true },
  });
  if (assignment === null) return;
  throw new ApiError("CONFLICT", {
    message:
      "Người này đang được phân công chấm một cuộc thi của đơn vị nên chưa làm Chủ trì đơn vị được.",
    hint: "Thay giám khảo ở cuộc thi đó, hoặc đợi công bố kết quả rồi thử lại.",
  });
}
