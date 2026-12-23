import {
  ApiError,
  checkSubmissionEditable,
  checkTeamEligibility,
  evaluateSubmissionPreflight,
  extractDraftPayloadFromVersionContent,
  transitionSubmission,
  type SubmissionLinkVerificationResult,
  type SubmissionStatus,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { lockTeamForUpdate } from "@/lib/locks/team";

import type { preflightSubmissionEndpoint, submitSubmissionEndpoint } from "./endpoints";
import {
  allocateNextVersionNo,
  findVersionContent,
  hasEligiblePreviousRoundResult,
} from "./handlers";
import { lockSubmissionForUpdate } from "@/lib/locks/submission";
import { reserveSubmissionAttempt } from "./submit-idempotency";

export interface PreflightDeps {
  prisma: () => PrismaClient;
  now: () => Date;
  verifyLink: (url: string) => Promise<SubmissionLinkVerificationResult>;
}

export interface SubmitDeps extends PreflightDeps {
  redis: Parameters<typeof reserveSubmissionAttempt>[0];
}

export function createPreflightSubmissionHandler(
  deps: PreflightDeps,
): ApiHandler<typeof preflightSubmissionEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const submissionId = params.submissionId.toLowerCase();
    const before = await loadSubmission(prisma, submissionId, userId);
    const verifiedLinks = await verifyLinks(before, deps);

    const result = await prisma.$transaction(async (tx) => {
      await lockTeamForUpdate(tx, before.teamId);
      await lockSubmissionForUpdate(tx, submissionId);
      const current = await loadSubmission(tx, submissionId, userId);
      assertDraftVersion(current, before.currentVersionNo);
      assertUnchangedLinks(current, before);
      const files = await loadFiles(tx, submissionId);
      return {
        checkedVersion: current.currentVersionNo,
        ...(await savePreflight(tx, current, files, verifiedLinks)),
      };
    });
    return Response.json(result);
  };
}

export function createSubmitSubmissionHandler(
  deps: SubmitDeps,
): ApiHandler<typeof submitSubmissionEndpoint> {
  return async ({ params, headers, request }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const submissionId = params.submissionId.toLowerCase();
    const expectedVersion = Number(headers["X-Submission-Version"]);
    const before = await loadSubmission(prisma, submissionId, userId);
    assertLeader(before, userId);
    const attempt = await reserveSubmissionAttempt(
      deps.redis,
      prisma,
      submissionId,
      userId,
      headers["Idempotency-Key"],
    );
    if (attempt.replay !== null) return Response.json(attempt.replay);

    try {
      assertCanSubmit(before, deps.now());
      assertDraftVersion(before, expectedVersion);
      // DNS and HTTPS run outside the transaction that serializes draft and official writes.
      const verifiedLinks = await verifyLinks(before, deps);
      const result = await prisma.$transaction(async (tx) => {
        // Keep competition and round configuration stable through the final deadline check.
        await tx.$queryRaw`SELECT id FROM competitions WHERE id = ${before.team.competitionId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM rounds WHERE id = ${before.roundId}::uuid FOR SHARE`;
        await lockTeamForUpdate(tx, before.teamId);
        await tx.$queryRaw`SELECT id FROM teams WHERE id = ${before.teamId}::uuid FOR SHARE`;
        await lockSubmissionForUpdate(tx, submissionId);

        const current = await loadSubmission(tx, submissionId, userId);
        assertLeader(current, userId);
        const hasEligiblePreviousRound = await hasEligiblePreviousRoundResult(
          tx,
          current.team.competitionId,
          current.teamId,
          current.round.seq,
        );
        assertCanSubmit(current, deps.now(), hasEligiblePreviousRound);

        assertDraftVersion(current, expectedVersion);
        if (current.submittedVersionNo !== before.submittedVersionNo) {
          throw draftChanged();
        }
        assertUnchangedLinks(current, before);
        // Scan updates may come from the worker. File upload/delete must also use the submission lock.
        await tx.$queryRaw`SELECT id FROM submission_files WHERE submission_id = ${submissionId}::uuid FOR SHARE`;
        const files = await loadFiles(tx, submissionId);
        const checklist = await savePreflight(tx, current, files, verifiedLinks);
        const blockers = checklist.checks.filter(
          (check) => !check.ok && check.severity === "BLOCKING",
        );
        const failedEligibility = blockers.some(
          ({ key }) => key === "TEAM_SIZE" || key === "INTER_SCHOOL",
        );
        // Commit link check results even when the checklist prevents an official version.
        if (blockers.length > 0) {
          return {
            outcome: "blocked" as const,
            error: new ApiError(failedEligibility ? "INTER_SCHOOL_REQUIRED" : "PREFLIGHT_FAILED", {
              details: { checks: blockers, links: checklist.links },
            }),
          };
        }

        const content =
          current.currentVersionNo === 0
            ? null
            : await findVersionContent(tx, submissionId, current.currentVersionNo);
        if (content === null && current.currentVersionNo !== 0) {
          throw new ApiError("CONFLICT", {
            message: "Không tìm thấy nội dung phiên bản hiện hành.",
            hint: "Tải lại hồ sơ và lưu bản nháp trước khi nộp.",
          });
        }
        const submittedVersion = await allocateNextVersionNo(tx, submissionId);
        const submittedAt = deps.now();
        const status = transitionSubmission({
          currentStatus: current.status as SubmissionStatus,
          targetStatus: "SUBMITTED",
          action: current.status === "DRAFT" ? "submit" : "resubmit",
          requirementsMet: checklist.passed,
          deadlineOpen: submittedAt <= current.round.submissionDeadline,
        });

        const version = await tx.submissionVersion.create({
          data: {
            submissionId,
            versionNo: submittedVersion,
            content: {
              fields: extractDraftPayloadFromVersionContent(content).fields,
              linksSnapshot: current.links.map(({ id, fieldKey, url }) => ({
                linkId: id,
                fieldKey,
                url,
              })),
              filesSnapshot: files.map(({ id, storageKey, sha256, originalName }) => ({
                fileId: id,
                objectKey: storageKey,
                sha256,
                originalName,
              })),
            },
            source: "OFFICIAL",
            createdById: userId,
            createdAt: submittedAt,
          },
          select: { id: true },
        });
        await tx.submission.update({
          where: { id: submissionId },
          data: {
            status,
            // Nộp không đổi nội dung nháp. Giữ baseVersion của autosave nếu đã có nháp.
            ...(current.currentVersionNo === 0 ? { currentVersionNo: submittedVersion } : {}),
            submittedVersionNo: submittedVersion,
            submittedAt,
            submittedById: userId,
          },
        });
        await attempt.record(version.id);
        return {
          outcome: "submitted" as const,
          body: { status, submittedVersion, submittedAt: submittedAt.toISOString() },
        };
      });
      if (result.outcome === "blocked") throw result.error;
      return Response.json(result.body);
    } catch (error) {
      // Delete only our IN_PROGRESS claim. A recorded receipt remains recoverable after an ambiguous commit.
      await attempt.release().catch(() => undefined);
      throw error;
    }
  };
}

async function loadSubmission(
  db: PrismaClient | Prisma.TransactionClient,
  id: string,
  userId: string,
) {
  const submission = await db.submission.findFirst({
    where: {
      id,
      team: { status: { not: "WITHDRAWN" }, members: { some: { userId, leftAt: null } } },
    },
    select: {
      id: true,
      teamId: true,
      roundId: true,
      status: true,
      currentVersionNo: true,
      submittedVersionNo: true,
      round: { select: { competitionId: true, seq: true, status: true, submissionDeadline: true } },
      team: {
        select: {
          status: true,
          competitionId: true,
          competition: {
            select: { status: true, minTeamSize: true, maxTeamSize: true, minUniversities: true },
          },
          members: {
            where: { leftAt: null },
            select: {
              userId: true,
              role: true,
              universityId: true,
              user: { select: { verificationStatus: true } },
            },
          },
        },
      },
      links: {
        orderBy: { fieldKey: "asc" },
        select: { id: true, url: true, fieldKey: true },
      },
    },
  });
  if (submission === null || submission.team.competitionId !== submission.round.competitionId) {
    throw new ApiError("NOT_FOUND");
  }
  return submission;
}

type SubmissionForPreflight = Awaited<ReturnType<typeof loadSubmission>>;

function assertLeader(submission: SubmissionForPreflight, userId: string) {
  if (
    !submission.team.members.some((member) => member.userId === userId && member.role === "LEADER")
  ) {
    throw new ApiError("NOT_TEAM_LEADER");
  }
}

function assertCanSubmit(
  submission: SubmissionForPreflight,
  now: Date,
  hasEligiblePreviousRound = true,
) {
  if (now > submission.round.submissionDeadline) throw new ApiError("DEADLINE_PASSED");
  const decision = checkSubmissionEditable({
    teamStatus: submission.team.status,
    competitionStatus: submission.team.competition.status,
    submissionStatus: submission.status,
    roundStatus: submission.round.status,
    submissionDeadline: submission.round.submissionDeadline,
    hasEligiblePreviousRound,
    now,
  });
  if (!decision.editable) {
    throw new ApiError(decision.errorCode, { message: decision.message, hint: decision.hint });
  }
}

function draftChanged() {
  return new ApiError("CONFLICT", {
    message: "Hồ sơ đã thay đổi trong lúc kiểm tra.",
    hint: "Tải lại bản nháp hiện tại rồi thử lại.",
  });
}

function assertDraftVersion(submission: SubmissionForPreflight, expectedVersion: number) {
  if (submission.currentVersionNo !== expectedVersion) {
    throw new ApiError("CONFLICT", {
      message: "Bản nháp đã thay đổi so với phiên bản được xác nhận.",
      hint: "Tải lại hồ sơ, xem thay đổi và chạy lại danh sách kiểm tra trước khi nộp.",
      details: { expectedVersion, currentVersion: submission.currentVersionNo },
    });
  }
}

function assertUnchangedLinks(current: SubmissionForPreflight, before: SubmissionForPreflight) {
  if (
    current.links.length !== before.links.length ||
    current.links.some(
      ({ id, url }, index) => id !== before.links[index]?.id || url !== before.links[index]?.url,
    )
  ) {
    throw draftChanged();
  }
}

function verifyLinks(submission: SubmissionForPreflight, deps: PreflightDeps) {
  return Promise.all(
    submission.links.map(async ({ id, url }) => ({ id, ...(await deps.verifyLink(url)) })),
  );
}

function loadFiles(tx: Prisma.TransactionClient, submissionId: string) {
  return tx.submissionFile.findMany({
    where: { submissionId, removedAt: null },
    orderBy: { id: "asc" },
    select: { id: true, storageKey: true, sha256: true, originalName: true, scanStatus: true },
  });
}

async function savePreflight(
  tx: Prisma.TransactionClient,
  submission: SubmissionForPreflight,
  files: Awaited<ReturnType<typeof loadFiles>>,
  verifiedLinks: Awaited<ReturnType<typeof verifyLinks>>,
) {
  const links = [];
  for (const { id, checkStatus, checkedAt, failureReason } of verifiedLinks) {
    const updated = await tx.submissionLink.updateMany({
      where: { id, OR: [{ checkedAt: null }, { checkedAt: { lte: checkedAt } }] },
      data: { checkStatus, checkedAt, failureReason },
    });
    if (updated.count === 0) {
      throw new ApiError("CONFLICT", {
        message: "Liên kết đã có kết quả kiểm tra mới hơn.",
        hint: "Chạy lại danh sách kiểm tra tiền nộp.",
      });
    }
    links.push({ id, checkStatus, failureReason, hint: linkHint(checkStatus, failureReason) });
  }
  const eligibility = checkTeamEligibility(submission.team.members, submission.team.competition);
  return {
    ...evaluateSubmissionPreflight({
      eligibility,
      fileScanStatuses: files.map(({ scanStatus }) => scanStatus),
      linkCheckStatuses: links.map(({ checkStatus }) => checkStatus),
      memberVerificationStatuses: submission.team.members.map(
        ({ user }) => user.verificationStatus,
      ),
      requiresInterSchool: submission.team.competition.minUniversities > 1,
    }),
    links,
  };
}

function linkHint(
  status: SubmissionLinkVerificationResult["checkStatus"],
  reason: SubmissionLinkVerificationResult["failureReason"],
) {
  if (status === "PUBLIC_OK") return null;
  if (status === "PRIVATE") return "Bật quyền xem công khai cho liên kết rồi kiểm tra lại.";
  if (status === "BLOCKED_DOMAIN") return "Dùng đường dẫn HTTPS từ tên miền được cho phép.";
  if (reason === "HTTP_NOT_FOUND") return "Kiểm tra lại URL hoặc khôi phục tài liệu đã bị xóa.";
  return "Thử kiểm tra lại sau. Nếu vẫn gặp lỗi, mở liên kết để kiểm tra URL.";
}
