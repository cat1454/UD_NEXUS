import { createHash } from "node:crypto";
import type { Prisma } from "@ud-nexus/db";
import { loadJudgeEligibilityForTeams } from "./scoring";
type Tx = Prisma.TransactionClient;

export async function eligibleChair(
  tx: Tx,
  competitionId: string,
  judgeId: string,
  teamIds: string[],
) {
  const user = await tx.user.findFirst({
    where: { id: judgeId, accountStatus: "ACTIVE" },
    select: { id: true },
  });
  if (!user || !teamIds.length) return false;
  const checks = await loadJudgeEligibilityForTeams(tx, { competitionId, judgeId, teamIds });
  return teamIds.every((id) => checks.get(id)?.eligible);
}

export async function councilSnapshot(tx: Tx, id: string) {
  const round = await tx.round.findUniqueOrThrow({
    where: { id },
    select: {
      id: true,
      competitionId: true,
      seq: true,
      chairId: true,
      draftAuthorId: true,
      councilReason: true,
      stagedScoringDigest: true,
      competition: {
        select: { rounds: { orderBy: { seq: "desc" }, take: 1, select: { id: true } } },
      },
    },
  });
  const rows = await tx.competitionResult.findMany({
    where: { roundId: id, status: "STAGED" },
    orderBy: { internalRank: "asc" },
    select: {
      teamId: true,
      internalRank: true,
      averageScore: true,
      tieBreakNote: true,
      outcome: true,
      awardTitle: true,
      medal: true,
      publicSummary: true,
      councilComment: true,
      team: { select: { name: true } },
    },
  });
  // Mức giải (#359) chỉ vào chữ ký khi có giá trị: vòng đã duyệt trước khi có cột vẫn giữ nguyên chữ ký.
  const signed = rows.map(({ medal, ...row }) => (medal === null ? row : { ...row, medal }));
  const digest = createHash("sha256")
    .update(JSON.stringify([round, signed]))
    .digest("hex");
  return { rows, digest, round };
}

export async function councilApproved(tx: Tx, id: string) {
  const r = await tx.round.findUniqueOrThrow({
    where: { id },
    select: {
      competition: { select: { councilRequired: true } },
      chairId: true,
      draftAuthorId: true,
      approvedDigest: true,
      councilState: true,
      approvedAt: true,
    },
  });
  if (!r.competition.councilRequired) return true;
  if (
    !r.chairId ||
    !r.draftAuthorId ||
    r.chairId === r.draftAuthorId ||
    r.councilState !== "APPROVED" ||
    !r.approvedAt
  )
    return false;
  const { rows, digest, round } = await councilSnapshot(tx, id);
  return (
    r.approvedDigest === digest &&
    eligibleChair(
      tx,
      round.competitionId,
      r.chairId,
      rows.map((row) => row.teamId),
    )
  );
}
