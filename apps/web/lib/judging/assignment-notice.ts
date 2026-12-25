import { buildJudgeAssignmentEvent, type JudgeAssignmentNoticeInput } from "@ud-nexus/core";
import { enqueueEvent, type Prisma } from "@ud-nexus/db";

/** Báo Giám khảo trong cùng giao dịch ghi phân công, để không báo cho lượt bị hoàn tác. */
export async function notifyJudgeAssignment(
  tx: Prisma.TransactionClient,
  input: Omit<JudgeAssignmentNoticeInput, "roundName" | "competitionTitle">,
): Promise<void> {
  const { name, competition } = await tx.round.findUniqueOrThrow({
    where: { id: input.roundId },
    select: { name: true, competition: { select: { title: true } } },
  });
  await enqueueEvent(
    tx,
    buildJudgeAssignmentEvent({ ...input, roundName: name, competitionTitle: competition.title }),
  );
}
