// Chỉ dùng trong test tích hợp: dựng điểm đã chốt cho vòng như sau khi BTC lưu dự thảo qua API-102.
// Dùng chung cho results-publisher, Web (API-104) và Worker để không chép logic chấm điểm vào từng fixture.
import { randomBytes, randomUUID } from "node:crypto";

import type { PrismaClient } from "@ud-nexus/db";
import { createTestFactories } from "@ud-nexus/db/testing/factories";

import { councilSnapshot } from "./council";
import { loadRoundRankings } from "./scoring";

const CRITERIA = 3;
const JUDGES = 2;
const SCORE = 8;

/**
 * Bảo đảm mỗi bài hợp lệ của vòng có hai bảng điểm LOCKED của giám khảo hợp lệ, rồi ghi
 * `rounds.staged_scoring_digest` theo điểm hiện tại. Gọi lại sau khi thêm đội để tính lại dấu phiên bản.
 */
export async function finalizeRoundScoring(db: PrismaClient, roundId: string, now = new Date()) {
  const round = await db.round.findUniqueOrThrow({
    where: { id: roundId },
    select: { competitionId: true, competition: { select: { createdById: true } } },
  });
  const { competitionId } = round;
  let rubric = await db.rubricCriterion.findMany({ where: { competitionId } });
  if (rubric.length === 0) {
    rubric = await db.rubricCriterion.createManyAndReturn({
      data: Array.from({ length: CRITERIA }, (_, i) => ({
        competitionId,
        name: `Tiêu chí ${i + 1}`,
        displayOrder: i + 1,
        tieBreakPriority: i + 1,
      })),
    });
  }
  const accepted = await db.invitation.findMany({
    where: { competitionId, kind: "JUDGE", status: "ACCEPTED" },
    select: { acceptedById: true },
    take: JUDGES,
  });
  const judgeIds = accepted.flatMap(({ acceptedById }) => (acceptedById ? [acceptedById] : []));
  const factories = createTestFactories(db, {
    namespace: "j" + randomUUID().replace(/-/g, "").slice(0, 9),
  });
  while (judgeIds.length < JUDGES) {
    const judge = await factories.user();
    await db.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId,
        email: judge.email,
        tokenHash: randomBytes(32).toString("hex"),
        status: "ACCEPTED",
        acceptedById: judge.id,
        acceptedAt: now,
        coiDeclaredAt: now,
        createdAt: now,
        invitedById: round.competition.createdById,
      },
    });
    judgeIds.push(judge.id);
  }
  const submissions = await db.submission.findMany({
    where: { roundId, status: { in: ["SUBMITTED", "UNDER_REVIEW"] } },
    select: { id: true, judgeAssignments: { select: { judgeId: true } } },
  });
  for (const submission of submissions) {
    for (const judgeId of judgeIds) {
      if (submission.judgeAssignments.some((a) => a.judgeId === judgeId)) continue;
      const assignment = await db.judgeAssignment.create({
        data: {
          competitionId,
          roundId,
          submissionId: submission.id,
          judgeId,
          assignedById: round.competition.createdById,
          status: "LOCKED",
        },
      });
      await db.score.create({
        data: {
          assignmentId: assignment.id,
          submissionId: submission.id,
          status: "LOCKED",
          lockedAt: now,
          average: SCORE,
          scoreItems: { create: rubric.map(({ id }) => ({ criterionId: id, value: SCORE })) },
        },
      });
    }
  }
  if (submissions.length === 0) return;
  const { digest } = await db.$transaction((tx) => loadRoundRankings(tx, roundId, competitionId));
  await db.round.update({ where: { id: roundId }, data: { stagedScoringDigest: digest } });
}

/**
 * Bật xét chọn Hội đồng cho cuộc thi của vòng, chỉ định một giám khảo không chấm bài làm Trưởng BGK rồi
 * duyệt đúng bản dự thảo hiện tại, như sau khi API-172 nhận APPROVE. Trả về ID Trưởng BGK.
 */
export async function approveCouncilDraft(
  db: PrismaClient,
  input: { readonly roundId: string; readonly draftAuthorId: string; readonly now?: Date },
): Promise<string> {
  const { roundId, draftAuthorId, now = new Date() } = input;
  const { competitionId } = await db.round.findUniqueOrThrow({
    where: { id: roundId },
    select: { competitionId: true },
  });
  const chair = await createTestFactories(db, {
    namespace: "c" + randomUUID().replace(/-/g, "").slice(0, 9),
  }).user();
  await db.invitation.create({
    data: {
      kind: "JUDGE",
      competitionId,
      email: chair.email,
      tokenHash: randomBytes(32).toString("hex"),
      status: "ACCEPTED",
      acceptedById: chair.id,
      acceptedAt: now,
      coiDeclaredAt: now,
      createdAt: now,
      invitedById: draftAuthorId,
    },
  });
  await db.competition.update({ where: { id: competitionId }, data: { councilRequired: true } });
  // Chữ ký gồm cả Trưởng BGK và người lập dự thảo, nên phải ghi hai cột này trước khi tính.
  await db.round.update({ where: { id: roundId }, data: { chairId: chair.id, draftAuthorId } });
  const { digest } = await db.$transaction((tx) => councilSnapshot(tx, roundId));
  await db.round.update({
    where: { id: roundId },
    data: {
      councilState: "APPROVED",
      councilVersion: { increment: 1 },
      approvedDigest: digest,
      approvedAt: now,
    },
  });
  return chair.id;
}
