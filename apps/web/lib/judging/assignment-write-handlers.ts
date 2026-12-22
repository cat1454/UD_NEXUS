import {
  ApiError,
  buildNotifyEvent,
  hasMinimumEligibleJudges,
  type JudgeEligibilityAssignment,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  enqueueEvent,
  toAuditCorrelationId,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { requireSession } from "@/lib/auth/guard";

import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import { loadJudgeEligibilityForTeam } from "./eligibility-data";
import type {
  createJudgeAssignmentsEndpoint,
  replaceJudgeAssignmentEndpoint,
  unlockJudgeScoreEndpoint,
} from "./assignment-write-endpoints";

export interface JudgeAssignmentWriteDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly session: typeof requireSession;
}

export const judgeAssignmentWriteDeps: JudgeAssignmentWriteDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  session: requireSession,
};

export function createJudgeAssignmentsHandler(
  deps: JudgeAssignmentWriteDeps,
): ApiHandler<typeof createJudgeAssignmentsEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const session = await deps.session(prisma, request, deps.now());
    if (session.user.systemRole === "ADMIN") throw new ApiError("FORBIDDEN");
    const actorId = session.user.id;
    const result = await prisma.$transaction(
      async (tx) => {
        const roundScope = await tx.round.findUnique({
          where: { id: params.roundId },
          select: { id: true, competitionId: true },
        });
        if (!roundScope) throw new ApiError("NOT_FOUND");
        const competition = await lockJudgingCompetition(tx, roundScope.competitionId);
        const membership = await requireOrganizerMember(tx, competition, actorId);
        const round = await tx.round.findUnique({
          where: { id: roundScope.id },
          select: { id: true, competitionId: true, status: true, judgingDeadline: true },
        });
        if (!round || round.competitionId !== competition.id) throw new ApiError("NOT_FOUND");
        const now = deps.now();
        if (
          !(["CLOSED", "JUDGING"] as string[]).includes(round.status) ||
          (round.judgingDeadline && round.judgingDeadline <= now)
        ) {
          throw new ApiError("CONFLICT");
        }

        const requestedIds = body.assignments.map((item) => item.submissionId);
        const submissions = await tx.submission.findMany({
          where: {
            id: { in: requestedIds },
            roundId: round.id,
            status: { in: ["SUBMITTED", "LINK_FIX_REQUIRED", "UNDER_REVIEW"] },
          },
          orderBy: [{ id: "asc" }],
          select: {
            id: true,
            teamId: true,
            status: true,
            team: { select: { competitionId: true } },
          },
        });
        if (
          submissions.length !== requestedIds.length ||
          submissions.some((submission) => submission.team.competitionId !== competition.id)
        ) {
          throw new ApiError("NOT_FOUND");
        }
        const bySubmission = new Map(submissions.map((submission) => [submission.id, submission]));
        const acceptedInvitations = await tx.invitation.findMany({
          where: {
            kind: "JUDGE",
            competitionId: competition.id,
            status: "ACCEPTED",
            acceptedById: { not: null },
          },
          orderBy: [{ acceptedById: "asc" }, { id: "asc" }],
          select: { acceptedById: true },
        });
        const candidateIds = [
          ...new Set(
            acceptedInvitations.flatMap((invitation) =>
              invitation.acceptedById ? [invitation.acceptedById] : [],
            ),
          ),
        ];
        const activeLoads = await tx.judgeAssignment.groupBy({
          by: ["judgeId"],
          where: {
            competitionId: competition.id,
            status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] },
          },
          _count: { _all: true },
        });
        const loadByJudge = new Map(activeLoads.map((row) => [row.judgeId, row._count._all]));
        const created: {
          submissionId: string;
          judgeId: string;
          assignmentId: string;
          status: string;
        }[] = [];
        const currentBySubmission = new Map<string, JudgeEligibilityAssignment[]>();

        for (const input of body.assignments) {
          const submission = bySubmission.get(input.submissionId);
          if (!submission) throw new ApiError("NOT_FOUND");
          const existing = await tx.judgeAssignment.findMany({
            where: {
              competitionId: competition.id,
              roundId: round.id,
              submissionId: submission.id,
              status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] },
            },
            orderBy: [{ assignedAt: "asc" }, { id: "asc" }],
            select: { id: true, judgeId: true, status: true },
          });
          const eligibilityRows: JudgeEligibilityAssignment[] = [];
          for (const row of existing) {
            const eligibility = await loadJudgeEligibilityForTeam(tx, {
              competitionId: competition.id,
              judgeId: row.judgeId,
              teamId: submission.teamId,
              assignmentStatus: row.status,
            });
            eligibilityRows.push({
              judgeId: row.judgeId,
              eligibility: eligibility.status,
              assignmentStatus: row.status,
            });
          }
          currentBySubmission.set(submission.id, eligibilityRows);

          let selectedJudgeIds: string[];
          if (body.mode === "AUTO") {
            const eligibleCandidates: { judgeId: string; load: number }[] = [];
            for (const judgeId of candidateIds) {
              const eligibility = await loadJudgeEligibilityForTeam(tx, {
                competitionId: competition.id,
                judgeId,
                teamId: submission.teamId,
              });
              if (eligibility.eligible)
                eligibleCandidates.push({ judgeId, load: loadByJudge.get(judgeId) ?? 0 });
            }
            const alreadyAssigned = new Set(
              eligibilityRows
                .filter((row) => row.eligibility === "ELIGIBLE")
                .map((row) => row.judgeId.toLowerCase()),
            );
            const chosen = eligibleCandidates
              .filter((candidate) => !alreadyAssigned.has(candidate.judgeId.toLowerCase()))
              .sort((a, b) => a.load - b.load || a.judgeId.localeCompare(b.judgeId))
              .slice(0, Math.max(0, 2 - countEligibleRows(eligibilityRows)))
              .map((candidate) => candidate.judgeId);
            selectedJudgeIds = chosen;
          } else {
            selectedJudgeIds = input.judgeIds;
            for (const judgeId of selectedJudgeIds) {
              const eligibility = await loadJudgeEligibilityForTeam(tx, {
                competitionId: competition.id,
                judgeId,
                teamId: submission.teamId,
                assignmentStatus: existing.find((row) => row.judgeId === judgeId)?.status ?? null,
              });
              if (eligibility.status === "COI_CONFLICT") throw new ApiError("COI_CONFLICT");
              if (eligibility.status === "FACULTY_REVIEW_PENDING") {
                throw new ApiError("CONFLICT", {
                  message: "Giám khảo đang chờ BTC rà soát COI theo khoa.",
                  hint: "Rà soát đầy đủ thành viên đội rồi thử lại.",
                  details: {
                    reason: "FACULTY_REVIEW_PENDING",
                    submissionId: submission.id,
                    judgeId,
                  },
                });
              }
              if (!eligibility.eligible) throw new ApiError("CONFLICT");
            }
          }

          const existingByJudge = new Map(existing.map((row) => [row.judgeId.toLowerCase(), row]));
          for (const judgeId of selectedJudgeIds) {
            const previous = existingByJudge.get(judgeId.toLowerCase());
            if (previous) {
              created.push({
                submissionId: submission.id,
                judgeId: previous.judgeId,
                assignmentId: previous.id,
                status: previous.status,
              });
              continue;
            }
            const assignment = await tx.judgeAssignment.create({
              data: {
                competitionId: competition.id,
                roundId: round.id,
                submissionId: submission.id,
                judgeId,
                assignedById: actorId,
                dueAt: round.judgingDeadline,
                status: "ASSIGNED",
              },
              select: { id: true, judgeId: true, status: true },
            });
            await appendAuditLog(tx, {
              actorId,
              actorRole: membership.role,
              action: "JUDGE_ASSIGNED",
              targetType: "JUDGE_ASSIGNMENT",
              targetId: assignment.id,
              reason:
                body.mode === "AUTO"
                  ? "Phân công tự động cân bằng tải."
                  : "BTC phân công thủ công.",
              afterData: {
                competitionId: competition.id,
                roundId: round.id,
                submissionId: submission.id,
                judgeId,
              },
              correlationId: toAuditCorrelationId(correlationId),
              createdAt: now,
            });
            created.push({
              submissionId: submission.id,
              judgeId: assignment.judgeId,
              assignmentId: assignment.id,
              status: assignment.status,
            });
            eligibilityRows.push({
              judgeId,
              eligibility: "ELIGIBLE",
              assignmentStatus: assignment.status,
            });
            loadByJudge.set(judgeId, (loadByJudge.get(judgeId) ?? 0) + 1);
          }
          currentBySubmission.set(submission.id, eligibilityRows);
        }

        if ([...currentBySubmission.values()].some((rows) => !hasMinimumEligibleJudges(rows))) {
          throw new ApiError("MIN_JUDGES_REQUIRED");
        }
        return { data: created };
      },
      { isolationLevel: "ReadCommitted" },
    );
    return Response.json(result, {
      status: 201,
      headers: { "cache-control": "private, no-store" },
    });
  };
}

export function createReplaceJudgeAssignmentHandler(
  deps: JudgeAssignmentWriteDeps,
): ApiHandler<typeof replaceJudgeAssignmentEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const session = await deps.session(prisma, request, deps.now());
    const actorId = session.user.id;
    const result = await prisma.$transaction(
      async (tx) => {
        const scope = await tx.judgeAssignment.findUnique({
          where: { id: params.assignmentId },
          select: { competitionId: true },
        });
        if (!scope) throw new ApiError("NOT_FOUND");
        const competition = await lockJudgingCompetition(tx, scope.competitionId);
        const membership = await requireOrganizerMember(tx, competition, actorId);
        await tx.$queryRaw`SELECT id FROM judge_assignments WHERE id = ${params.assignmentId}::uuid FOR UPDATE`;
        const old = await tx.judgeAssignment.findFirst({
          where: { id: params.assignmentId, competitionId: competition.id },
          select: {
            id: true,
            roundId: true,
            submissionId: true,
            judgeId: true,
            status: true,
            dueAt: true,
            competitionId: true,
            round: { select: { competitionId: true, judgingDeadline: true } },
            submission: {
              select: {
                roundId: true,
                teamId: true,
                team: { select: { competitionId: true } },
              },
            },
          },
        });
        if (!old) throw new ApiError("NOT_FOUND");
        if (
          old.round.competitionId !== competition.id ||
          old.submission.roundId !== old.roundId ||
          old.submission.team.competitionId !== competition.id
        ) {
          throw new ApiError("NOT_FOUND");
        }
        const now = deps.now();
        const deadline = old.dueAt;
        if (!["ASSIGNED", "IN_PROGRESS"].includes(old.status) || !deadline || deadline >= now)
          throw new ApiError("CONFLICT");
        if (body.newJudgeId === old.judgeId) throw new ApiError("CONFLICT");
        const alreadyAssigned = await tx.judgeAssignment.findFirst({
          where: {
            competitionId: competition.id,
            roundId: old.roundId,
            submissionId: old.submissionId,
            judgeId: body.newJudgeId,
            status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] },
          },
          select: { id: true },
        });
        if (alreadyAssigned) throw new ApiError("CONFLICT");
        const nextEligibility = await loadJudgeEligibilityForTeam(tx, {
          competitionId: competition.id,
          judgeId: body.newJudgeId,
          teamId: old.submission.teamId,
        });
        if (nextEligibility.status === "COI_CONFLICT") throw new ApiError("COI_CONFLICT");
        if (nextEligibility.status === "FACULTY_REVIEW_PENDING") {
          throw new ApiError("CONFLICT", {
            message: "Giám khảo đang chờ BTC rà soát COI theo khoa.",
            hint: "Rà soát đầy đủ thành viên đội rồi thử lại.",
            details: { reason: "FACULTY_REVIEW_PENDING" },
          });
        }
        if (!nextEligibility.eligible) throw new ApiError("CONFLICT");

        const rows = await tx.judgeAssignment.findMany({
          where: {
            competitionId: competition.id,
            roundId: old.roundId,
            submissionId: old.submissionId,
            status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] },
          },
          orderBy: [{ assignedAt: "asc" }, { id: "asc" }],
          select: { judgeId: true, status: true },
        });
        const eligibilityRows: JudgeEligibilityAssignment[] = [];
        for (const row of rows) {
          if (row.judgeId === old.judgeId) continue;
          const eligibility = await loadJudgeEligibilityForTeam(tx, {
            competitionId: competition.id,
            judgeId: row.judgeId,
            teamId: old.submission.teamId,
            assignmentStatus: row.status,
          });
          eligibilityRows.push({
            judgeId: row.judgeId,
            eligibility: eligibility.status,
            assignmentStatus: row.status,
          });
        }
        eligibilityRows.push({
          judgeId: body.newJudgeId,
          eligibility: "ELIGIBLE",
          assignmentStatus: "ASSIGNED",
        });
        if (!hasMinimumEligibleJudges(eligibilityRows)) throw new ApiError("MIN_JUDGES_REQUIRED");

        const replacement = await tx.judgeAssignment.create({
          data: {
            competitionId: competition.id,
            roundId: old.roundId,
            submissionId: old.submissionId,
            judgeId: body.newJudgeId,
            assignedById: actorId,
            dueAt: old.dueAt ?? old.round.judgingDeadline,
            status: "ASSIGNED",
          },
          select: { id: true, judgeId: true, status: true },
        });
        await tx.judgeAssignment.update({
          where: { id: old.id },
          data: { status: "REPLACED", replacedById: replacement.id },
        });
        await appendAuditLog(tx, {
          actorId,
          actorRole: membership.role,
          action: "JUDGE_ASSIGNMENT_REPLACED",
          targetType: "JUDGE_ASSIGNMENT",
          targetId: old.id,
          reason: body.reason,
          beforeData: { status: old.status, judgeId: old.judgeId },
          afterData: {
            status: "REPLACED",
            replacedById: replacement.id,
            newJudgeId: replacement.judgeId,
          },
          correlationId: toAuditCorrelationId(correlationId),
          createdAt: now,
        });
        return {
          assignmentId: old.id,
          status: "REPLACED" as const,
          replacedById: replacement.id,
          replacement: {
            assignmentId: replacement.id,
            judgeId: replacement.judgeId,
            status: "ASSIGNED" as const,
          },
        };
      },
      { isolationLevel: "ReadCommitted" },
    );
    return Response.json(result, { headers: { "cache-control": "private, no-store" } });
  };
}

export function createUnlockJudgeScoreHandler(
  deps: JudgeAssignmentWriteDeps,
): ApiHandler<typeof unlockJudgeScoreEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const session = await deps.session(prisma, request, deps.now());
    if (session.user.systemRole === "ADMIN") throw new ApiError("FORBIDDEN");
    const actorId = session.user.id;
    const result = await prisma.$transaction(
      async (tx) => {
        const scope = await tx.score.findUnique({
          where: { id: params.scoreId },
          select: { assignment: { select: { competitionId: true } } },
        });
        if (!scope) throw new ApiError("NOT_FOUND");
        const competition = await lockJudgingCompetition(tx, scope.assignment.competitionId);
        const membership = await requireOrganizerMember(tx, competition, actorId);
        await tx.$queryRaw`SELECT id FROM scores WHERE id = ${params.scoreId}::uuid FOR UPDATE`;
        const score = await tx.score.findFirst({
          where: { id: params.scoreId, assignment: { competitionId: competition.id } },
          select: {
            id: true,
            status: true,
            lockedAt: true,
            submissionId: true,
            assignmentId: true,
            assignment: {
              select: {
                id: true,
                submissionId: true,
                status: true,
                judgeId: true,
                competitionId: true,
                roundId: true,
                submission: {
                  select: {
                    roundId: true,
                    teamId: true,
                    team: { select: { competitionId: true } },
                  },
                },
                round: { select: { competitionId: true, resultsPublishedAt: true } },
              },
            },
          },
        });
        if (!score) throw new ApiError("NOT_FOUND");
        if (
          score.assignment.competitionId !== competition.id ||
          score.assignment.round.competitionId !== competition.id ||
          score.assignment.submissionId !== score.submissionId ||
          score.assignment.submission.roundId !== score.assignment.roundId ||
          score.assignment.submission.team.competitionId !== competition.id
        ) {
          throw new ApiError("NOT_FOUND");
        }
        if (score.assignment.round.resultsPublishedAt !== null)
          throw new ApiError("RESULTS_ALREADY_PUBLISHED");
        if (score.status !== "LOCKED" || score.assignment.status !== "LOCKED")
          throw new ApiError("CONFLICT");
        const eligibility = await loadJudgeEligibilityForTeam(tx, {
          competitionId: competition.id,
          judgeId: score.assignment.judgeId,
          teamId: score.assignment.submission.teamId,
          assignmentStatus: score.assignment.status,
        });
        if (eligibility.status === "COI_CONFLICT") throw new ApiError("COI_CONFLICT");
        if (eligibility.status !== "ELIGIBLE") throw new ApiError("CONFLICT");
        const now = deps.now();
        await tx.score.update({
          where: { id: score.id },
          data: { status: "UNLOCKED", unlockedById: actorId, unlockReason: body.reason },
        });
        await tx.judgeAssignment.update({
          where: { id: score.assignment.id },
          data: { status: "IN_PROGRESS" },
        });
        await appendAuditLog(tx, {
          actorId,
          actorRole: membership.role,
          action: "JUDGE_SCORE_UNLOCKED",
          targetType: "SCORE",
          targetId: score.id,
          reason: body.reason,
          beforeData: { status: score.status, assignmentStatus: score.assignment.status },
          afterData: {
            status: "UNLOCKED",
            assignmentStatus: "IN_PROGRESS",
            assignmentId: score.assignment.id,
            judgeId: score.assignment.judgeId,
          },
          correlationId: toAuditCorrelationId(correlationId),
          createdAt: now,
        });
        const lockedVersion = score.lockedAt?.toISOString() ?? "unknown";
        await enqueueEvent(
          tx,
          buildNotifyEvent({
            aggregateType: "SCORE",
            aggregateId: score.id,
            dedupeKey: `score-unlocked:${score.id}:${lockedVersion}`,
            type: "JUDGE_SCORE_UNLOCKED",
            eventGroup: "ROLE_EVENTS",
            recipientIds: [score.assignment.judgeId],
            title: "Bảng điểm đã được mở khóa",
            body: "BTC đã mở khóa bảng điểm của bạn để tiếp tục cập nhật.",
            linkPath: `/judge/assignments/${score.assignment.id}`,
          }),
        );
        return {
          scoreId: score.id,
          status: "UNLOCKED" as const,
          assignmentId: score.assignment.id,
          assignmentStatus: "IN_PROGRESS" as const,
        };
      },
      { isolationLevel: "ReadCommitted" },
    );
    return Response.json(result, { headers: { "cache-control": "private, no-store" } });
  };
}

async function requireOrganizerMember(
  tx: Prisma.TransactionClient,
  competition: { id: string; organizerUnitId: string },
  actorId: string,
) {
  await tx.$queryRaw`SELECT id FROM organizer_units WHERE id = ${competition.organizerUnitId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT user_id FROM organizer_members WHERE organizer_unit_id = ${competition.organizerUnitId}::uuid AND user_id = ${actorId}::uuid FOR UPDATE`;
  const membership = await tx.organizerMember.findUnique({
    where: {
      organizerUnitId_userId: { organizerUnitId: competition.organizerUnitId, userId: actorId },
    },
  });
  if (
    !membership ||
    membership.revokedAt !== null ||
    !["LEAD", "COLLABORATOR"].includes(membership.role)
  )
    throw new ApiError("NOT_FOUND");
  return membership;
}

function countEligibleRows(rows: readonly JudgeEligibilityAssignment[]) {
  return new Set(
    rows
      .filter(
        (row) =>
          row.eligibility === "ELIGIBLE" &&
          ["ASSIGNED", "IN_PROGRESS", "LOCKED"].includes(row.assignmentStatus),
      )
      .map((row) => row.judgeId.toLowerCase()),
  ).size;
}
