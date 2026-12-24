import { createHash } from "node:crypto";
import {
  ApiError,
  calculateScoreAverage,
  officialLinkCheckSchema,
  officialLinksManifestSchema,
  pageMeta,
  toSkipTake,
  type Principal,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { requirePrincipal, requireSession } from "@/lib/auth/guard";

import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import { loadJudgeEligibilityForTeam, loadJudgeEligibilityForTeams } from "./eligibility-data";
import type {
  getJudgeAssignmentEndpoint,
  listJudgeAssignmentsEndpoint,
  lockJudgeScoreEndpoint,
  saveJudgeScoreEndpoint,
} from "./score-endpoints";

export interface JudgeScoreDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly principal: typeof requirePrincipal;
  readonly session: typeof requireSession;
}

export const judgeScoreDeps: JudgeScoreDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  principal: requirePrincipal,
  session: requireSession,
};

const activeAssignmentStatuses = ["ASSIGNED", "IN_PROGRESS", "LOCKED"] as const;

export function createListJudgeAssignmentsHandler(
  deps: JudgeScoreDeps,
): ApiHandler<typeof listJudgeAssignmentsEndpoint> {
  return async ({ request, query }) => {
    const prisma = deps.prisma();
    const { principal } = await deps.principal(prisma, request, deps.now());
    assertNotAdmin(principal);

    const where: Prisma.JudgeAssignmentWhereInput = {
      judgeId: principal.userId,
      status: query.status ?? { in: [...activeAssignmentStatuses] },
      ...(query.competitionId === undefined ? {} : { competitionId: query.competitionId }),
      ...(query.roundId === undefined ? {} : { roundId: query.roundId }),
    };

    const data = await prisma.$transaction(
      async (tx) => {
        const scopes = await tx.judgeAssignment.findMany({
          where,
          distinct: ["competitionId"],
          orderBy: { competitionId: "asc" },
          select: { competitionId: true },
        });
        for (const scope of scopes) await lockJudgingCompetition(tx, scope.competitionId);

        const rows = await tx.judgeAssignment.findMany({
          where: { ...where, competitionId: { in: scopes.map((scope) => scope.competitionId) } },
          orderBy: [{ dueAt: "asc" }, { id: "asc" }],
          select: {
            id: true,
            competitionId: true,
            roundId: true,
            submissionId: true,
            judgeId: true,
            status: true,
            dueAt: true,
            competition: { select: { title: true } },
            round: { select: { id: true, competitionId: true, name: true, judgingDeadline: true } },
            submission: {
              select: {
                roundId: true,
                teamId: true,
                status: true,
                submittedVersionNo: true,
                officialLinkCheck: true,
                team: { select: { competitionId: true, name: true } },
              },
            },
            score: { select: { status: true } },
          },
        });

        const scopedRows = rows.filter(
          (row) =>
            row.judgeId === principal.userId &&
            row.round.competitionId === row.competitionId &&
            row.submission.roundId === row.roundId &&
            row.submission.team.competitionId === row.competitionId,
        );
        const teamsByCompetition = new Map<string, Set<string>>();
        for (const row of scopedRows) {
          const teamIds = teamsByCompetition.get(row.competitionId) ?? new Set<string>();
          teamIds.add(row.submission.teamId);
          teamsByCompetition.set(row.competitionId, teamIds);
        }

        const eligibleTeamsByCompetition = new Map<string, Set<string>>();
        for (const [competitionId, teamIds] of teamsByCompetition) {
          const eligibilityByTeam = await loadJudgeEligibilityForTeams(tx, {
            competitionId,
            judgeId: principal.userId,
            teamIds: [...teamIds],
          });
          eligibleTeamsByCompetition.set(
            competitionId,
            new Set(
              [...eligibilityByTeam]
                .filter(([, eligibility]) => eligibility.status === "ELIGIBLE")
                .map(([teamId]) => teamId),
            ),
          );
        }
        return scopedRows.filter((row) =>
          eligibleTeamsByCompetition.get(row.competitionId)?.has(row.submission.teamId),
        );
      },
      { isolationLevel: "ReadCommitted" },
    );

    const { skip, take } = toSkipTake(query);
    const page = data.slice(skip, skip + take);
    const total = data.length;
    return Response.json(
      {
        data: page.map((row) => ({
          assignmentId: row.id,
          competitionId: row.competitionId,
          competitionName: row.competition.title,
          roundId: row.roundId,
          roundName: row.round.name,
          submissionId: row.submissionId,
          teamName: row.submission.team.name,
          assignmentStatus: row.status as "ASSIGNED" | "IN_PROGRESS" | "LOCKED",
          scoreStatus: (row.score?.status as "DRAFT" | "UNLOCKED" | "LOCKED" | undefined) ?? null,
          judgingDeadlineAt: row.round.judgingDeadline?.toISOString() ?? null,
          linkWarning: hasLinkWarning(
            row.submission.status,
            row.submission.submittedVersionNo,
            row.submission.officialLinkCheck,
          ),
        })),
        meta: pageMeta(query, total),
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}

export function createGetJudgeAssignmentHandler(
  deps: JudgeScoreDeps,
): ApiHandler<typeof getJudgeAssignmentEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const { principal } = await deps.principal(prisma, request, deps.now());
    assertNotAdmin(principal);

    const result = await prisma.$transaction(
      async (tx) => {
        const scope = await tx.judgeAssignment.findUnique({
          where: { id: params.assignmentId },
          select: { competitionId: true },
        });
        if (scope === null) throw new ApiError("NOT_FOUND");
        const competition = await lockJudgingCompetition(tx, scope.competitionId);
        await tx.$queryRaw`SELECT id FROM judge_assignments WHERE id = ${params.assignmentId}::uuid FOR UPDATE`;
        const assignment = await tx.judgeAssignment.findFirst({
          where: { id: params.assignmentId, competitionId: competition.id },
          select: {
            id: true,
            competitionId: true,
            roundId: true,
            submissionId: true,
            judgeId: true,
            status: true,
            round: {
              select: {
                id: true,
                competitionId: true,
                name: true,
                status: true,
                judgingDeadline: true,
                resultsPublishedAt: true,
              },
            },
            submission: {
              select: {
                id: true,
                roundId: true,
                teamId: true,
                status: true,
                submittedVersionNo: true,
                submittedAt: true,
                officialLinkCheck: true,
                team: { select: { competitionId: true } },
              },
            },
            score: {
              select: {
                id: true,
                assignmentId: true,
                submissionId: true,
                status: true,
                average: true,
                comment: true,
                lockedAt: true,
                scoreItems: {
                  orderBy: { criterionId: "asc" },
                  select: { criterionId: true, value: true, comment: true },
                },
              },
            },
          },
        });
        if (
          assignment === null ||
          assignment.judgeId !== principal.userId ||
          assignment.status === "REPLACED" ||
          assignment.round.competitionId !== competition.id ||
          assignment.roundId !== assignment.round.id ||
          assignment.submission.roundId !== assignment.roundId ||
          assignment.submission.team.competitionId !== competition.id ||
          (assignment.score?.assignmentId !== undefined &&
            assignment.score.assignmentId !== assignment.id) ||
          (assignment.score?.submissionId !== undefined &&
            assignment.score.submissionId !== assignment.submissionId)
        ) {
          throw new ApiError("NOT_FOUND");
        }

        assertEligibleJudge(
          await loadJudgeEligibilityForTeam(tx, {
            competitionId: competition.id,
            judgeId: assignment.judgeId,
            teamId: assignment.submission.teamId,
            assignmentStatus: assignment.status,
          }),
        );

        const judgingNow =
          assignment.round.status === "JUDGING" && assignment.submission.status === "UNDER_REVIEW";
        const readAfterDone =
          assignment.round.status === "DONE" &&
          assignment.status === "LOCKED" &&
          assignment.score?.status === "LOCKED";
        if (!judgingNow && !readAfterDone) throw new ApiError("CONFLICT");
        if (assignment.round.resultsPublishedAt !== null && !readAfterDone)
          throw new ApiError("RESULTS_ALREADY_PUBLISHED");
        if (assignment.status === "LOCKED" && assignment.score?.status !== "LOCKED")
          throw new ApiError("CONFLICT");

        const versionNo = assignment.submission.submittedVersionNo;
        if (versionNo === null || assignment.submission.submittedAt === null)
          throw new ApiError("CONFLICT");
        const version = await tx.submissionVersion.findUnique({
          where: { submissionId_versionNo: { submissionId: assignment.submission.id, versionNo } },
          select: { source: true, content: true },
        });
        const manifest = officialLinksManifestSchema.safeParse(version?.content);
        const fields = extractStringFields(version?.content);
        const linkCheck = officialLinkCheckSchema.safeParse(
          assignment.submission.officialLinkCheck,
        );
        if (
          !manifest.success ||
          fields === null ||
          !(version?.source === "OFFICIAL" || version?.source === "LINK_FIX") ||
          !linkCheck.success ||
          linkCheck.data.version !== versionNo ||
          !linkChecksMatchManifest(linkCheck.data.links, manifest.data.linksSnapshot)
        ) {
          throw new ApiError("CONFLICT");
        }

        const fileIds = manifest.data.filesSnapshot.map(({ fileId }) => fileId);
        const files = await tx.submissionFile.findMany({
          where: { submissionId: assignment.submission.id, id: { in: fileIds } },
          select: {
            id: true,
            originalName: true,
            mimeType: true,
            sizeBytes: true,
            sha256: true,
            scanStatus: true,
          },
        });
        const filesById = new Map(files.map((file) => [file.id, file]));
        const orderedFiles = manifest.data.filesSnapshot.map((snapshot) =>
          filesById.get(snapshot.fileId),
        );
        if (
          orderedFiles.some(
            (file, index) =>
              file === undefined ||
              file.scanStatus !== "CLEAN" ||
              file.originalName !== manifest.data.filesSnapshot[index]?.originalName ||
              file.sha256 !== manifest.data.filesSnapshot[index]?.sha256,
          )
        ) {
          throw new ApiError("CONFLICT");
        }

        const rubric = await tx.rubricCriterion.findMany({
          where: { competitionId: competition.id },
          orderBy: [{ tieBreakPriority: "asc" }, { id: "asc" }],
          select: { id: true, name: true, description: true, tieBreakPriority: true },
        });
        if (rubric.length < 3 || rubric.length > 5) throw new ApiError("CONFLICT");

        const checksById = new Map(linkCheck.data.links.map((link) => [link.linkId, link]));
        const allowOnlyPublicLinks = linkCheck.data.expiredAt !== undefined;
        const links = manifest.data.linksSnapshot.flatMap((link) => {
          const check = checksById.get(link.linkId);
          if (!check || (allowOnlyPublicLinks && check.checkStatus !== "PUBLIC_OK")) return [];
          return [
            {
              linkId: link.linkId,
              fieldKey: link.fieldKey,
              url: link.url,
              checkStatus: check.checkStatus,
              failureReason: check.failureReason,
            },
          ];
        });

        return {
          assignmentId: assignment.id,
          assignmentStatus: assignment.status as "ASSIGNED" | "IN_PROGRESS" | "LOCKED",
          competitionId: competition.id,
          round: {
            roundId: assignment.round.id,
            name: assignment.round.name,
            status: assignment.round.status as "JUDGING" | "DONE",
            judgingDeadlineAt: assignment.round.judgingDeadline?.toISOString() ?? null,
          },
          submission: {
            submissionId: assignment.submission.id,
            submittedVersionNo: versionNo,
            submittedAt: assignment.submission.submittedAt.toISOString(),
            fields,
            links,
            files: orderedFiles.map((file) => ({
              fileId: file!.id,
              originalName: file!.originalName,
              mimeType: file!.mimeType,
              sizeBytes: Number(file!.sizeBytes),
              scanStatus: "CLEAN" as const,
            })),
          },
          rubric: rubric.map((criterion) => ({
            criterionId: criterion.id,
            name: criterion.name,
            description: criterion.description,
            tieBreakPriority: criterion.tieBreakPriority,
          })),
          score: assignment.score
            ? {
                scoreId: assignment.score.id,
                status: assignment.score.status as "DRAFT" | "UNLOCKED" | "LOCKED",
                items: assignment.score.scoreItems.map(numericScoreItem),
                overallComment: assignment.score.comment,
                average:
                  assignment.score.average === null ? null : Number(assignment.score.average),
                lockedAt: assignment.score.lockedAt?.toISOString() ?? null,
              }
            : null,
        };
      },
      { isolationLevel: "ReadCommitted" },
    );

    return Response.json(result, { headers: { "cache-control": "private, no-store" } });
  };
}

// Canonicalize the persisted fields so a reordering of criteria does not invalidate a draft.
function scoreRevision(
  id: string,
  overallComment: string | null,
  items: readonly { criterionId: string; value: number; comment: string | null }[],
) {
  const rows = items
    .map((i) => [i.criterionId.toLowerCase(), i.value, i.comment] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));
  return createHash("sha256")
    .update(JSON.stringify([id, overallComment, rows]))
    .digest("hex");
}

export function createSaveJudgeScoreHandler(
  deps: JudgeScoreDeps,
): ApiHandler<typeof saveJudgeScoreEndpoint> {
  return async ({ request, params, body }) => {
    const prisma = deps.prisma();
    const session = await deps.session(prisma, request, deps.now());
    assertNotAdmin({ systemRole: session.user.systemRole });
    const saved = await prisma.$transaction(
      async (tx) => {
        const assignment = await lockJudgeAssignmentForScore(
          tx,
          params.assignmentId,
          session.user.id,
        );
        const competition = await lockJudgingCompetition(tx, assignment.competitionId);
        await lockAssignmentRow(tx, assignment.id);
        const current = await readAssignmentForScoring(tx, assignment.id, competition.id);
        assertAssignmentOwnerAndScope(current, session.user.id, competition.id);
        assertWritableRound(current.round, current.submission);
        assertNotReplaced(current.status);
        assertEligibleJudge(
          await loadJudgeEligibilityForTeam(tx, {
            competitionId: competition.id,
            judgeId: current.judgeId,
            teamId: current.submission.teamId,
            assignmentStatus: current.status,
          }),
        );

        const rubricIds = await loadRubricIds(tx, competition.id);
        if (body.items.some((item) => !rubricIds.has(item.criterionId.toLowerCase()))) {
          throw validationErrorForRubric();
        }

        await tx.$queryRaw`SELECT id FROM scores WHERE assignment_id = ${current.id}::uuid FOR UPDATE`;
        const existing = await tx.score.findUnique({
          where: { assignmentId: current.id },
          select: {
            id: true,
            submissionId: true,
            status: true,
            comment: true,
            average: true,
            lockedAt: true,
            scoreItems: {
              orderBy: { criterionId: "asc" },
              select: { criterionId: true, value: true, comment: true },
            },
          },
        });
        if (existing && existing.submissionId !== current.submissionId)
          throw new ApiError("NOT_FOUND");
        if (existing?.status === "LOCKED" || current.status === "LOCKED")
          throw new ApiError("SCORE_LOCKED");
        if (existing && !(existing.status === "DRAFT" || existing.status === "UNLOCKED"))
          throw new ApiError("CONFLICT");
        if (current.status !== "ASSIGNED" && current.status !== "IN_PROGRESS")
          throw new ApiError("CONFLICT");
        if (existing?.status === "UNLOCKED" && current.status !== "IN_PROGRESS")
          throw new ApiError("CONFLICT");

        const contentChanged =
          existing === null ||
          existing.comment !== body.overallComment ||
          !sameScoreItems(existing.scoreItems.map(numericScoreItem), body.items);
        const score = existing
          ? contentChanged
            ? await tx.score.update({
                where: { id: existing.id },
                data: {
                  comment: body.overallComment,
                  average: null,
                  lockedAt: null,
                },
                select: { id: true, status: true, average: true, lockedAt: true },
              })
            : existing
          : await tx.score.create({
              data: {
                assignmentId: current.id,
                submissionId: current.submissionId,
                status: "DRAFT",
                comment: body.overallComment,
              },
              select: { id: true, status: true, average: true, lockedAt: true },
            });
        if (contentChanged) {
          await tx.scoreItem.deleteMany({ where: { scoreId: score.id } });
        }
        if (contentChanged && body.items.length > 0) {
          await tx.scoreItem.createMany({
            data: body.items.map((item) => ({
              scoreId: score.id,
              criterionId: item.criterionId.toLowerCase(),
              value: item.value,
              comment: item.comment,
            })),
          });
        }
        if (current.status === "ASSIGNED") {
          await tx.judgeAssignment.update({
            where: { id: current.id },
            data: { status: "IN_PROGRESS" },
          });
        }
        return {
          scoreId: score.id,
          revision: scoreRevision(score.id, body.overallComment, body.items),
          status: score.status as "DRAFT" | "UNLOCKED",
          assignmentId: current.id,
          assignmentStatus: "IN_PROGRESS" as const,
          items: body.items,
          overallComment: body.overallComment,
          average: score.average === null ? null : Number(score.average),
          lockedAt: score.lockedAt?.toISOString() ?? null,
        };
      },
      { isolationLevel: "ReadCommitted" },
    );
    return Response.json(saved, { headers: { "cache-control": "private, no-store" } });
  };
}

export function createLockJudgeScoreHandler(
  deps: JudgeScoreDeps,
): ApiHandler<typeof lockJudgeScoreEndpoint> {
  return async ({ request, params, headers }) => {
    const prisma = deps.prisma();
    const session = await deps.session(prisma, request, deps.now());
    assertNotAdmin({ systemRole: session.user.systemRole });
    const locked = await prisma.$transaction(
      async (tx) => {
        const scope = await lockJudgeAssignmentForScore(tx, params.assignmentId, session.user.id);
        const competition = await lockJudgingCompetition(tx, scope.competitionId);
        await lockAssignmentRow(tx, scope.id);
        const assignment = await readAssignmentForScoring(tx, scope.id, competition.id);
        assertAssignmentOwnerAndScope(assignment, session.user.id, competition.id);
        assertWritableRound(assignment.round, assignment.submission);
        assertNotReplaced(assignment.status);
        assertEligibleJudge(
          await loadJudgeEligibilityForTeam(tx, {
            competitionId: competition.id,
            judgeId: assignment.judgeId,
            teamId: assignment.submission.teamId,
            assignmentStatus: assignment.status,
          }),
        );

        await tx.$queryRaw`SELECT id FROM scores WHERE assignment_id = ${assignment.id}::uuid FOR UPDATE`;
        const score = await tx.score.findUnique({
          where: { assignmentId: assignment.id },
          select: {
            id: true,
            submissionId: true,
            status: true,
            comment: true,
            scoreItems: {
              orderBy: { criterionId: "asc" },
              select: { criterionId: true, value: true, comment: true },
            },
          },
        });
        if (score?.status === "LOCKED" || assignment.status === "LOCKED")
          throw new ApiError("SCORE_LOCKED");
        if (!score || score.submissionId !== assignment.submissionId)
          throw validationErrorForRubric();
        if (
          assignment.status !== "IN_PROGRESS" ||
          !(score.status === "DRAFT" || score.status === "UNLOCKED")
        )
          throw new ApiError("CONFLICT");

        const expected = headers["x-score-revision"];
        if (
          expected &&
          expected !==
            scoreRevision(score.id, score.comment, score.scoreItems.map(numericScoreItem))
        ) {
          throw new ApiError("CONFLICT", {
            hint: "Bản nháp đã đổi ở cửa sổ khác. Tải lại và kiểm tra điểm cùng nhận xét trước khi khóa.",
          });
        }
        const rubricIds = await loadRubricIds(tx, competition.id);
        const itemIds = score.scoreItems.map(({ criterionId }) => criterionId.toLowerCase());
        if (
          rubricIds.size < 3 ||
          rubricIds.size > 5 ||
          itemIds.length !== rubricIds.size ||
          new Set(itemIds).size !== itemIds.length ||
          itemIds.some((id) => !rubricIds.has(id))
        ) {
          throw validationErrorForRubric();
        }

        const average = calculateScoreAverage(score.scoreItems.map(({ value }) => Number(value)));
        const lockedAt = deps.now();
        await tx.score.update({
          where: { id: score.id },
          data: { status: "LOCKED", average, lockedAt },
        });
        await tx.judgeAssignment.update({
          where: { id: assignment.id },
          data: { status: "LOCKED" },
        });
        return {
          scoreId: score.id,
          status: "LOCKED" as const,
          assignmentId: assignment.id,
          assignmentStatus: "LOCKED" as const,
          average: Number(average),
          lockedAt: lockedAt.toISOString(),
        };
      },
      { isolationLevel: "ReadCommitted" },
    );
    return Response.json(locked, { headers: { "cache-control": "private, no-store" } });
  };
}

async function lockJudgeAssignmentForScore(
  tx: Prisma.TransactionClient,
  assignmentId: string,
  judgeId: string,
) {
  const scope = await tx.judgeAssignment.findUnique({
    where: { id: assignmentId },
    select: { id: true, competitionId: true, judgeId: true, status: true },
  });
  if (!scope || scope.judgeId !== judgeId) throw new ApiError("NOT_FOUND");
  if (scope.status === "REPLACED") throw new ApiError("CONFLICT");
  return scope;
}

async function lockAssignmentRow(tx: Prisma.TransactionClient, assignmentId: string) {
  await tx.$queryRaw`SELECT id FROM judge_assignments WHERE id = ${assignmentId}::uuid FOR UPDATE`;
}

const scoringAssignmentSelect = {
  id: true,
  competitionId: true,
  roundId: true,
  submissionId: true,
  judgeId: true,
  status: true,
  round: { select: { id: true, competitionId: true, status: true, resultsPublishedAt: true } },
  submission: {
    select: {
      id: true,
      roundId: true,
      teamId: true,
      status: true,
      team: { select: { competitionId: true } },
    },
  },
} as const satisfies Prisma.JudgeAssignmentSelect;

async function readAssignmentForScoring(
  tx: Prisma.TransactionClient,
  assignmentId: string,
  competitionId: string,
) {
  const assignment = await tx.judgeAssignment.findFirst({
    where: { id: assignmentId, competitionId },
    select: scoringAssignmentSelect,
  });
  if (assignment === null) throw new ApiError("NOT_FOUND");
  return assignment;
}

function assertAssignmentOwnerAndScope(
  assignment: Awaited<ReturnType<typeof readAssignmentForScoring>>,
  judgeId: string,
  competitionId: string,
) {
  if (
    assignment.judgeId !== judgeId ||
    assignment.competitionId !== competitionId ||
    assignment.round.competitionId !== competitionId ||
    assignment.submission.roundId !== assignment.roundId ||
    assignment.submission.team.competitionId !== competitionId
  ) {
    throw new ApiError("NOT_FOUND");
  }
}

function assertWritableRound(
  round: { status: string; resultsPublishedAt: Date | null },
  submission: { status: string },
) {
  if (round.resultsPublishedAt !== null) throw new ApiError("RESULTS_ALREADY_PUBLISHED");
  if (round.status !== "JUDGING" || submission.status !== "UNDER_REVIEW")
    throw new ApiError("CONFLICT");
}

function assertNotReplaced(status: string) {
  if (status === "REPLACED") throw new ApiError("CONFLICT");
}

function numericScoreItem(item: {
  criterionId: string;
  value: { toNumber(): number };
  comment: string | null;
}) {
  return { ...item, value: item.value.toNumber() };
}

function sameScoreItems(
  existing: readonly { criterionId: string; value: number; comment: string | null }[],
  requested: readonly { criterionId: string; value: number; comment: string | null }[],
) {
  if (existing.length !== requested.length) return false;
  const existingById = new Map(existing.map((item) => [item.criterionId.toLowerCase(), item]));
  return requested.every((item) => {
    const current = existingById.get(item.criterionId.toLowerCase());
    return current?.value === item.value && current.comment === item.comment;
  });
}

function assertNotAdmin(principal: Pick<Principal, "systemRole">) {
  if (principal.systemRole === "ADMIN") throw new ApiError("NOT_FOUND");
}

function assertEligibleJudge(eligibility: Awaited<ReturnType<typeof loadJudgeEligibilityForTeam>>) {
  if (eligibility.status === "ELIGIBLE") return;
  if (eligibility.status === "COI_CONFLICT") throw new ApiError("COI_CONFLICT");
  if (eligibility.status === "FACULTY_REVIEW_PENDING") {
    throw new ApiError("CONFLICT", {
      message: "Giám khảo đang chờ Ban tổ chức rà soát xung đột lợi ích theo khoa.",
      hint: "Chờ Ban tổ chức hoàn tất rà soát trước khi xem hoặc sửa điểm.",
      details: { reason: "FACULTY_REVIEW_PENDING" },
    });
  }
  if (eligibility.status === "COI_UNDECLARED") {
    throw new ApiError("CONFLICT", {
      message: "Giám khảo chưa khai báo xung đột lợi ích.",
      hint: "Hoàn tất khai báo xung đột lợi ích trước khi xem hoặc sửa điểm.",
      details: { reason: "COI_UNDECLARED" },
    });
  }
  throw new ApiError("NOT_FOUND");
}

async function loadRubricIds(tx: Prisma.TransactionClient, competitionId: string) {
  const criteria = await tx.rubricCriterion.findMany({
    where: { competitionId },
    select: { id: true },
  });
  return new Set(criteria.map(({ id }) => id.toLowerCase()));
}

function validationErrorForRubric() {
  return new ApiError("VALIDATION_ERROR", {
    message: "Bảng điểm phải có đúng một điểm hợp lệ cho từng tiêu chí của cuộc thi.",
    hint: "Tải lại bộ tiêu chí và hoàn tất các điểm còn thiếu trước khi khóa.",
  });
}

function hasLinkWarning(status: string, submittedVersionNo: number | null, rawCheck: unknown) {
  if (status === "LINK_FIX_REQUIRED") return true;
  if (submittedVersionNo === null) return true;
  const check = officialLinkCheckSchema.safeParse(rawCheck);
  return (
    !check.success ||
    check.data.version !== submittedVersionNo ||
    check.data.links.some(({ checkStatus }) => checkStatus !== "PUBLIC_OK")
  );
}

function extractStringFields(rawContent: unknown): Record<string, string> | null {
  if (typeof rawContent !== "object" || rawContent === null || Array.isArray(rawContent))
    return null;
  const fields = (rawContent as Record<string, unknown>).fields;
  if (typeof fields !== "object" || fields === null || Array.isArray(fields)) return null;
  const entries = Object.entries(fields);
  if (entries.some(([, value]) => typeof value !== "string")) return null;
  return Object.fromEntries(entries);
}

function linkChecksMatchManifest(
  checks: readonly { linkId: string; fieldKey: string; url: string }[],
  manifest: readonly { linkId: string; fieldKey: string; url: string }[],
) {
  return (
    checks.length === manifest.length &&
    checks.every((check) =>
      manifest.some(
        (link) =>
          link.linkId === check.linkId &&
          link.fieldKey === check.fieldKey &&
          link.url === check.url,
      ),
    )
  );
}
