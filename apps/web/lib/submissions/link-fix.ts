import {
  ApiError,
  isLinkFixWindowOpen,
  officialLinkCheckSchema,
  officialLinksManifestSchema,
  toSubmissionLinkApiError,
  transitionSubmission,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  findOfficialSubmissionVersion,
  toAuditCorrelationId,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { lockTeamForUpdate } from "@/lib/locks/team";

import type { fixSubmissionLinkEndpoint } from "./endpoints";
import { allocateNextVersionNo } from "./handlers";
import { lockSubmissionForUpdate } from "@/lib/locks/submission";
import type { PreflightDeps } from "./submit-handlers";

export function createFixSubmissionLinkHandler(
  deps: PreflightDeps,
): ApiHandler<typeof fixSubmissionLinkEndpoint> {
  return async ({ body, params, request, correlationId }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    if (Object.keys(body).some((key) => key !== "url")) throw new ApiError("CONFLICT");

    const submissionId = params.submissionId.toLowerCase();
    const linkId = params.linkId.toLowerCase();
    const before = await loadRepair(prisma, submissionId, userId, linkId, deps.now);
    const result = await deps.verifyLink(body.url);

    const response = await prisma.$transaction(async (tx) => {
      await lockTeamForUpdate(tx, before.teamId);
      await lockSubmissionForUpdate(tx, submissionId);
      const current = await loadRepair(tx, submissionId, userId, linkId, deps.now);
      if (
        current.deadline.getTime() !== before.deadline.getTime() ||
        current.link.url !== before.link.url
      ) {
        throw new ApiError("CONFLICT");
      }
      if (result.checkStatus !== "PUBLIC_OK" || !result.normalizedUrl) {
        throw toSubmissionLinkApiError(result);
      }

      const version = await findOfficialSubmissionVersion(tx, submissionId, current.check.version);
      const content = version?.content;
      if (
        !content ||
        typeof content !== "object" ||
        Array.isArray(content) ||
        !Array.isArray(content.linksSnapshot)
      ) {
        throw new ApiError("CONFLICT");
      }
      const manifest = officialLinksManifestSchema.safeParse(content);
      const linkIndex = manifest.success
        ? manifest.data.linksSnapshot.findIndex(
            (link) => link.linkId === linkId && link.url === current.link.url,
          )
        : -1;
      const originalLink = content.linksSnapshot[linkIndex];
      if (!originalLink || typeof originalLink !== "object" || Array.isArray(originalLink)) {
        throw new ApiError("CONFLICT");
      }
      const updatedLink = {
        ...current.link,
        url: result.normalizedUrl,
        checkStatus: result.checkStatus,
        failureReason: null,
        checkedAt: result.checkedAt.toISOString(),
      };
      const links = current.check.links.map((link) =>
        link.linkId === linkId ? updatedLink : link,
      );
      const submittedVersion = await allocateNextVersionNo(tx, submissionId);
      const now = deps.now();
      if (!isLinkFixWindowOpen(current.deadline, now)) throw new ApiError("LINK_FIX_WINDOW_CLOSED");
      const status = links.some(({ checkStatus }) => checkStatus !== "PUBLIC_OK")
        ? "LINK_FIX_REQUIRED"
        : transitionSubmission({
            currentStatus: "LINK_FIX_REQUIRED",
            targetStatus: "SUBMITTED",
            action: "fixLink",
            requirementsMet: true,
            linkFixWindowOpen: true,
          });
      const deadline = status === "LINK_FIX_REQUIRED" ? current.deadline : null;
      await tx.submissionVersion.create({
        data: {
          submissionId,
          versionNo: submittedVersion,
          source: "LINK_FIX",
          createdById: userId,
          createdAt: now,
          content: {
            ...content,
            linksSnapshot: content.linksSnapshot.map((link, index) =>
              index === linkIndex ? { ...originalLink, url: updatedLink.url } : link,
            ),
          },
        },
      });
      await tx.submission.update({
        where: { id: submissionId },
        data: {
          status,
          submittedVersionNo: submittedVersion,
          linkFixDeadline: deadline,
          officialLinkCheck: { version: submittedVersion, links },
        },
      });
      await appendAuditLog(tx, {
        actorId: userId,
        action: "SUBMISSION_LINK_FIXED",
        targetType: "SUBMISSION",
        targetId: submissionId,
        beforeData: { submittedVersion: current.check.version },
        afterData: { submittedVersion, linkId, status },
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      });
      return {
        status,
        submittedVersion,
        link: updatedLink,
        linkFixDeadline: deadline?.toISOString() ?? null,
      };
    });
    return Response.json(response);
  };
}

async function loadRepair(
  db: PrismaClient | Prisma.TransactionClient,
  submissionId: string,
  userId: string,
  linkId: string,
  now: () => Date,
) {
  const submission = await db.submission.findFirst({
    where: {
      id: submissionId,
      team: { status: { not: "WITHDRAWN" }, members: { some: { userId, leftAt: null } } },
    },
    select: {
      teamId: true,
      status: true,
      submittedVersionNo: true,
      linkFixDeadline: true,
      officialLinkCheck: true,
      team: {
        select: {
          competitionId: true,
          members: { where: { userId, leftAt: null }, select: { role: true } },
        },
      },
      round: { select: { competitionId: true } },
    },
  });
  if (!submission || submission.team.competitionId !== submission.round.competitionId) {
    throw new ApiError("NOT_FOUND");
  }
  if (submission.team.members[0]?.role !== "LEADER") throw new ApiError("NOT_TEAM_LEADER");
  const deadline = submission.linkFixDeadline;
  if (deadline && !isLinkFixWindowOpen(deadline, now())) {
    throw new ApiError("LINK_FIX_WINDOW_CLOSED");
  }
  if (submission.status !== "LINK_FIX_REQUIRED" || !deadline) throw new ApiError("CONFLICT");
  const parsed = officialLinkCheckSchema.safeParse(submission.officialLinkCheck);
  if (!parsed.success || parsed.data.version !== submission.submittedVersionNo) {
    throw new ApiError("CONFLICT");
  }
  const link = parsed.data.links.find((item) => item.linkId === linkId);
  if (!link || link.checkStatus === "PUBLIC_OK") {
    throw new ApiError("CONFLICT", {
      message: "Đường dẫn này không nằm trong phạm vi được sửa.",
      hint: "Tải lại hồ sơ và chọn một đường dẫn đang được yêu cầu sửa.",
    });
  }
  return { teamId: submission.teamId, check: parsed.data, deadline, link };
}
