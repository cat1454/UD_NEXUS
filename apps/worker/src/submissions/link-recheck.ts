import {
  SUBMISSION_LINK_FIX_EXPIRE_EVENT,
  SUBMISSION_LINK_FIX_WINDOW_MS,
  SUBMISSION_LINK_RECHECK_EVENT,
  buildNotifyEvent,
  isLinkFixWindowOpen,
  officialLinkCheckSchema,
  officialLinksManifestSchema,
  submissionLinkFixExpireEventSchema,
  submissionLinkRecheckEventSchema,
  transitionSubmission,
  type SubmissionLinkVerificationResult,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  enqueueEvent,
  findOfficialSubmissionVersion,
  lockSubmissionForUpdate,
  toAuditCorrelationId,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";
import { verifySubmissionLinkWithNode } from "@ud-nexus/link-check";

import { saveInApp } from "../notifications/notify";
import type { Consumer } from "../outbox/poll";

interface RecheckDeps {
  prisma: PrismaClient;
  now?: () => Date;
  verifyLink?: (url: string) => Promise<SubmissionLinkVerificationResult>;
}

const LINK_CHECK_CONCURRENCY = 4;

export function submissionLinkRecheckHandlers({
  prisma,
  now = () => new Date(),
  verifyLink = verifySubmissionLinkWithNode,
}: RecheckDeps): ReadonlyMap<string, Consumer> {
  const recheck: Consumer = async (event) => {
    const { submissionId, submittedVersion } = submissionLinkRecheckEventSchema.parse(
      event.payload,
    );
    if (!(await findPendingRecheck(prisma, submissionId, submittedVersion))) return;
    const version = await findOfficialSubmissionVersion(prisma, submissionId, submittedVersion);
    const { linksSnapshot } = officialLinksManifestSchema.parse(version?.content);
    const checked: {
      link: (typeof linksSnapshot)[number];
      result: SubmissionLinkVerificationResult;
    }[] = [];
    for (let index = 0; index < linksSnapshot.length; index += LINK_CHECK_CONCURRENCY) {
      const batch = linksSnapshot.slice(index, index + LINK_CHECK_CONCURRENCY);
      checked.push(
        ...(await Promise.all(
          batch.map(async (link) => ({
            link,
            result: await verifyLink(link.url),
          })),
        )),
      );
    }

    await prisma.$transaction(async (tx) => {
      await lockSubmissionForUpdate(tx, submissionId);
      const submission = await findPendingRecheck(tx, submissionId, submittedVersion);
      if (!submission) return;
      const recheckedAt = now();
      const links = checked.map(({ link, result }) => ({
        ...link,
        checkStatus: result.checkStatus,
        failureReason: result.failureReason,
        checkedAt: result.checkedAt.toISOString(),
      }));
      for (const { link, result } of checked) {
        await tx.submissionLink.updateMany({
          where: {
            id: link.linkId,
            submissionId,
            url: link.url,
            OR: [{ checkedAt: null }, { checkedAt: { lte: result.checkedAt } }],
          },
          data: {
            checkStatus: result.checkStatus,
            failureReason: result.failureReason,
            checkedAt: result.checkedAt,
            recheckedBeforeJudgingAt: recheckedAt,
          },
        });
      }

      const failedCount = links.filter(({ checkStatus }) => checkStatus !== "PUBLIC_OK").length;
      const notificationAt = now();
      const deadline = failedCount
        ? new Date(notificationAt.getTime() + SUBMISSION_LINK_FIX_WINDOW_MS)
        : null;
      const status = deadline
        ? transitionSubmission({
            currentStatus: "SUBMITTED",
            targetStatus: "LINK_FIX_REQUIRED",
            action: "requestLinkFix",
            requirementsMet: true,
          })
        : "SUBMITTED";
      await tx.submission.update({
        where: { id: submissionId },
        data: {
          officialLinkCheck: { version: submittedVersion, links },
          status,
          linkFixDeadline: deadline,
        },
      });
      if (!deadline) return;

      const members = await tx.teamMember.findMany({
        where: { teamId: submission.teamId, leftAt: null, user: { anonymizedAt: null } },
        select: { userId: true },
      });
      const recipientIds = members.map(({ userId }) => userId);
      if (recipientIds.length > 0) {
        const notice = buildNotifyEvent({
          aggregateType: "SUBMISSION",
          aggregateId: submissionId,
          dedupeKey: `submission-link-fix:${submissionId}:${submittedVersion}`,
          type: "SUBMISSION_LINK_FIX_REQUIRED",
          eventGroup: "DEADLINE",
          recipientIds,
          title: "Cần sửa liên kết bài nộp",
          body: `${failedCount} liên kết trong bài nộp không truy cập công khai được. Trong 24 giờ, Trưởng nhóm hãy mở bài nộp và cập nhật các liên kết được đánh dấu. Kiểm tra quyền xem công khai hoặc dùng URL HTTPS từ nền tảng được hỗ trợ.`,
          linkPath: `/teams/${submission.teamId}/submissions/${submission.roundId}`,
        });
        const noticeEvent = await enqueueEvent(tx, {
          ...notice,
          correlationId: event.correlationId,
        });
        // The always-on channel is delivered with the opening of the window. NOTIFY handles email.
        await saveInApp(tx, noticeEvent, notice.payload, recipientIds, notificationAt);
      }
      await enqueueEvent(tx, {
        aggregateType: "SUBMISSION",
        aggregateId: submissionId,
        eventType: SUBMISSION_LINK_FIX_EXPIRE_EVENT,
        payload: { submissionId, deadline: deadline.toISOString() },
        idempotencyKey: `submission-link-fix-expire:${submissionId}:${submittedVersion}`,
        availableAt: new Date(deadline.getTime() + 1),
        correlationId: event.correlationId,
      });
    });
  };

  const expire: Consumer = async (event) => {
    const { submissionId, deadline } = submissionLinkFixExpireEventSchema.parse(event.payload);
    await prisma.$transaction(async (tx) => {
      await lockSubmissionForUpdate(tx, submissionId);
      const submission = await tx.submission.findUnique({ where: { id: submissionId } });
      if (!submission?.linkFixDeadline || submission.linkFixDeadline.toISOString() !== deadline)
        return;
      const expiredAt = now();
      if (isLinkFixWindowOpen(submission.linkFixDeadline, expiredAt)) {
        throw new Error("Link fix expiry delivered before its deadline");
      }
      const check = officialLinkCheckSchema.parse(submission.officialLinkCheck);
      if (check.expiredAt || check.version !== submission.submittedVersionNo) return;
      await appendAuditLog(tx, {
        action: "SUBMISSION_LINK_FIX_EXPIRED",
        targetType: "SUBMISSION",
        targetId: submissionId,
        afterData: {
          submittedVersion: check.version,
          deadline,
          unresolvedLinkIds: check.links
            .filter(({ checkStatus }) => checkStatus !== "PUBLIC_OK")
            .map(({ linkId }) => linkId),
        },
        correlationId: toAuditCorrelationId(event.correlationId),
        createdAt: expiredAt,
      });
      await tx.submission.update({
        where: { id: submissionId },
        data: { officialLinkCheck: { ...check, expiredAt: expiredAt.toISOString() } },
      });
    });
  };

  return new Map([
    [SUBMISSION_LINK_RECHECK_EVENT, recheck],
    [SUBMISSION_LINK_FIX_EXPIRE_EVENT, expire],
  ]);
}

async function findPendingRecheck(
  db: PrismaClient | Prisma.TransactionClient,
  id: string,
  submittedVersion: number,
) {
  const submission = await db.submission.findFirst({
    where: { id, submittedVersionNo: submittedVersion, status: "SUBMITTED" },
    select: { teamId: true, roundId: true, officialLinkCheck: true },
  });
  const check = officialLinkCheckSchema.safeParse(submission?.officialLinkCheck);
  return check.success && check.data.version === submittedVersion ? null : submission;
}
