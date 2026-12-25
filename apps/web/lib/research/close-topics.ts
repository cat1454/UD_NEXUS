// Đóng đề tài gợi ý và từ chối đơn còn chờ (ADR-58), dùng khi giảng viên đóng, nhận sinh viên hoặc mất vai trò.
import { RESEARCH_TOPIC_CLOSED_REASONS, buildResearchTopicEvent } from "@ud-nexus/core";
import { enqueueEvent, type Prisma } from "@ud-nexus/db";

interface TopicRef {
  readonly id: string;
  readonly title: string;
}

/** Từ chối mọi đơn còn chờ của đề tài vừa đóng và báo từng người. Gọi khi đang giữ khóa đề tài. */
export async function declinePending(
  tx: Prisma.TransactionClient,
  topic: TopicRef,
  input: { readonly reason: string; readonly now: Date; readonly correlationId: string },
): Promise<void> {
  const declined = await tx.researchTopicApplication.updateManyAndReturn({
    where: { topicId: topic.id, status: "PENDING" },
    data: { status: "DECLINED", decisionReason: input.reason, decidedAt: input.now },
    select: { id: true, applicantId: true },
  });
  for (const application of declined) {
    await enqueueEvent(tx, {
      ...buildResearchTopicEvent({
        kind: "DECLINED",
        topicId: topic.id,
        topicTitle: topic.title,
        applicationId: application.id,
        recipientId: application.applicantId,
      }),
      correlationId: input.correlationId,
    });
  }
}

/** Người đăng không còn vai trò giảng viên. Gọi khi đang giữ khóa danh tính của người đó. */
export async function closeTopicsOfFormerAdvisor(
  tx: Prisma.TransactionClient,
  input: { readonly advisorId: string; readonly now: Date; readonly correlationId: string },
): Promise<void> {
  const topics = await tx.$queryRaw<TopicRef[]>`
    SELECT id, title FROM research_topics
    WHERE advisor_id = ${input.advisorId}::uuid AND status = 'OPEN'
    ORDER BY id FOR UPDATE`;
  for (const topic of topics) {
    await declinePending(tx, topic, {
      reason: RESEARCH_TOPIC_CLOSED_REASONS.ADVISOR_LEFT,
      now: input.now,
      correlationId: input.correlationId,
    });
  }
  await tx.researchTopic.updateMany({
    where: { id: { in: topics.map(({ id }) => id) } },
    data: { status: "CLOSED", updatedAt: input.now },
  });
}
