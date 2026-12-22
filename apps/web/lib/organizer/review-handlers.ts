import {
  ApiError,
  ORGANIZER_MEMBER_ROLES,
  officialLinkCheckSchema,
  officialLinksManifestSchema,
  type Principal,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";
import { z } from "zod";
import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";
import { assertCompetitionOrganizer } from "@/lib/access/competition-organizer";
import type { readReviewEndpoint, writeReviewEndpoint } from "./review-endpoints";

async function submitted(tx: Prisma.TransactionClient, id: string, principal: Principal) {
  const target = await tx.submission.findUnique({
    where: { id },
    select: { round: { select: { competition: { select: { id: true, organizerUnitId: true } } } } },
  });
  if (target === null) throw new ApiError("NOT_FOUND");
  await assertCompetitionOrganizer(tx, {
    principal,
    competition: target.round.competition,
    roles: ORGANIZER_MEMBER_ROLES,
  });
  const [row] = await tx.$queryRaw<{ id: string }[]>`
 SELECT s.id FROM submissions s
 JOIN rounds r ON r.id=s.round_id
 JOIN teams t ON t.id=s.team_id AND t.competition_id=r.competition_id
 WHERE s.id=${id}::uuid AND s.submitted_version_no IS NOT NULL
 AND s.status <> 'DRAFT' FOR UPDATE OF s`;
  if (!row) throw new ApiError("NOT_FOUND");
  return tx.submission.findUniqueOrThrow({
    where: { id },
    select: {
      submittedVersionNo: true,
      officialLinkCheck: true,
      reviewNote: true,
      reviewVerdict: true,
      firstReviewSnapshotStatus: true,
      team: { select: { name: true } },
      round: { select: { competition: { select: { id: true, organizerUnitId: true } } } },
    },
  });
}

export function reviewHandlers(prisma: () => PrismaClient = getPrisma, now = () => new Date()) {
  async function withReview<T>(
    request: Request,
    id: string,
    run: (
      tx: Prisma.TransactionClient,
      s: Awaited<ReturnType<typeof submitted>>,
      userId: string,
    ) => Promise<T>,
  ) {
    const db = prisma();
    const { principal } = await requirePrincipal(db, request, now());
    const result = await db.$transaction(async (tx) => {
      const s = await submitted(tx, id, principal);
      return run(tx, s, principal.userId);
    });
    return Response.json(result, { headers: { "cache-control": "private, no-store" } });
  }
  const get: ApiHandler<typeof readReviewEndpoint> = ({
    request,
    params: { submissionId },
    query,
  }) =>
    withReview(request, submissionId, async (tx, s) => {
      const currentVersion = s.submittedVersionNo!;
      const version = query.version ?? currentVersion;
      const where = { submissionId, source: { in: ["OFFICIAL", "LINK_FIX"] } };
      const record = await tx.submissionVersion.findFirst({
        where: { ...where, versionNo: version },
        select: { content: true },
      });
      if (!record || version > currentVersion) throw new ApiError("NOT_FOUND");
      const manifest = officialLinksManifestSchema
        .extend({ fields: z.record(z.string(), z.string()) })
        .safeParse(record.content);
      if (!manifest.success) throw new ApiError("CONFLICT");
      const check = officialLinkCheckSchema.safeParse(s.officialLinkCheck);
      const links = manifest.data.linksSnapshot.map((link) => {
        const verified =
          check.success && check.data.version === version
            ? check.data.links.find(
                (v) =>
                  v.linkId === link.linkId && v.fieldKey === link.fieldKey && v.url === link.url,
              )
            : undefined;
        return {
          linkId: link.linkId,
          url: link.url,
          fieldKey: link.fieldKey,
          checkStatus: verified?.checkStatus ?? "PENDING",
          failureReason: verified?.failureReason ?? null,
          embeddable:
            verified?.checkStatus === "PUBLIC_OK" &&
            /^https:\/\/[^?#]+\.(pdf|png|jpe?g|webp)(?:[?#]|$)/i.test(link.url),
        };
      });
      const files = await tx.submissionFile.findMany({
        where: {
          submissionId,
          id: { in: manifest.data.filesSnapshot.map((x) => x.fileId) },
          scanStatus: "CLEAN",
        },
        select: { id: true, sha256: true, originalName: true, sizeBytes: true, mimeType: true },
      });
      const history = await tx.submissionVersion.findMany({
        where: { ...where, versionNo: { lte: currentVersion } },
        orderBy: { versionNo: "desc" },
        select: { versionNo: true, createdAt: true },
      });
      return {
        competitionId: s.round.competition.id,
        teamName: s.team.name,
        version,
        currentVersion,
        reviewNote: s.reviewNote,
        reviewVerdict: s.reviewVerdict,
        history: history.map((v) => ({
          version: v.versionNo,
          createdAt: v.createdAt.toISOString(),
        })),
        fields: manifest.data.fields,
        links,
        files: manifest.data.filesSnapshot.flatMap((x) => {
          const file = files.find(
            (v) => v.id === x.fileId && v.sha256 === x.sha256 && v.originalName === x.originalName,
          );
          return file
            ? [
                {
                  fileId: file.id,
                  originalName: file.originalName,
                  sizeBytes: Number(file.sizeBytes),
                  mimeType: file.mimeType,
                  scanStatus: "CLEAN",
                },
              ]
            : [];
        }),
      };
    });
  const put: ApiHandler<typeof writeReviewEndpoint> = ({
    request,
    params: { submissionId },
    body,
  }) =>
    withReview(request, submissionId, async (tx, s, userId) => {
      if (body.version !== undefined && body.version !== s.submittedVersionNo)
        throw new ApiError("CONFLICT", {
          hint: "Bài đã có phiên bản mới. Tải lại trước khi rà soát.",
        });
      const official = await tx.submissionVersion.findFirst({
        where: {
          submissionId,
          versionNo: s.submittedVersionNo!,
          source: { in: ["OFFICIAL", "LINK_FIX"] },
        },
        select: { id: true, source: true },
      });
      if (!official) throw new ApiError("NOT_FOUND");
      const snapshotPending = s.firstReviewSnapshotStatus === "PENDING";
      // Bản nháp và bản nộp dùng chung dãy số phiên bản, nên bản nộp đầu tiên không nhất thiết là số 1.
      const captureFirstReview =
        snapshotPending &&
        official.source === "OFFICIAL" &&
        (await tx.submissionVersion.count({
          where: {
            submissionId,
            versionNo: { lt: s.submittedVersionNo! },
            source: { in: ["OFFICIAL", "LINK_FIX"] },
          },
        })) === 0;
      return tx.submission.update({
        where: { id: submissionId },
        data: {
          reviewVerdict: body.verdict,
          reviewNote: body.note,
          reviewedById: userId,
          ...(snapshotPending
            ? {
                firstReviewSnapshotStatus: captureFirstReview ? "SNAPSHOTTED" : "UNOBSERVABLE",
                ...(captureFirstReview
                  ? { firstReviewVerdict: body.verdict, firstReviewAt: now() }
                  : { firstReviewAt: now() }),
              }
            : {}),
        },
        select: { reviewVerdict: true, reviewNote: true },
      });
    });
  return { get, put };
}
