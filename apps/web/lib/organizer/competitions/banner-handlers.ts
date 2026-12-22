import { createHash, randomUUID } from "node:crypto";

import { ApiError, type Principal } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { lockCompetitionForOrganizer } from "@/lib/access/competition-organizer";
import { readBannerImageMultipart } from "./banner-upload";
import type {
  deleteOrganizerCompetitionBannerEndpoint,
  uploadOrganizerCompetitionBannerEndpoint,
} from "./endpoints";

export interface OrganizerBannerDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly putObject: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>;
  readonly deleteObject: (key: string) => Promise<void>;
}

const EDITABLE_BANNER_STATUSES = new Set(["DRAFT", "PUBLISHED"]);

async function assertBannerScope(
  prisma: PrismaClient,
  competitionId: string,
  principal: Principal,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const { unitStatus } = await lockCompetitionForOrganizer(tx, principal, competitionId);
    if (unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
    const competition = await tx.competition.findUniqueOrThrow({
      where: { id: competitionId },
      select: { status: true },
    });
    if (!EDITABLE_BANNER_STATUSES.has(competition.status)) {
      throw new ApiError("CONFLICT", {
        message: "Chỉ thay đổi ảnh bìa khi cuộc thi ở trạng thái bản nháp hoặc đã công bố.",
      });
    }
  });
}

async function bestEffortDelete(
  deleteObject: (key: string) => Promise<void>,
  key: string,
  competitionId: string,
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await deleteObject(key);
      return;
    } catch {
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
  const keyDigest = createHash("sha256").update(key).digest("hex").slice(0, 12);
  console.error("[API-179] banner cleanup failed after retries", {
    competitionId,
    objectKeySha256Prefix: keyDigest,
  });
}

export function createUploadOrganizerCompetitionBannerHandler(
  deps: OrganizerBannerDeps,
): ApiHandler<typeof uploadOrganizerCompetitionBannerEndpoint> {
  return async ({ request, params, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    await assertBannerScope(prisma, params.competitionId, principal);
    const image = await readBannerImageMultipart(request);

    const objectKey = `competitions/${params.competitionId}/banner/${randomUUID()}.${image.ext}`;
    await deps.putObject(objectKey, image.bytes, image.contentType);
    const digest = createHash("sha256").update(image.bytes).digest("hex");
    let oldKey: string | null = null;
    let slug = "";
    try {
      await prisma.$transaction(async (tx) => {
        const { role, unitStatus } = await lockCompetitionForOrganizer(
          tx,
          principal,
          params.competitionId,
        );
        if (unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");

        const competition = await tx.competition.findUniqueOrThrow({
          where: { id: params.competitionId },
          select: { slug: true, status: true, bannerFileKey: true },
        });
        if (!EDITABLE_BANNER_STATUSES.has(competition.status)) {
          throw new ApiError("CONFLICT", {
            message: "Chỉ thay đổi ảnh bìa khi cuộc thi ở trạng thái bản nháp hoặc đã công bố.",
          });
        }
        oldKey = competition.bannerFileKey;
        slug = competition.slug;
        await tx.competition.update({
          where: { id: params.competitionId },
          data: { bannerFileKey: objectKey },
        });
        await appendAuditLog(tx, {
          actorId: principal.userId,
          actorRole: role,
          action: "COMPETITION_BANNER_UPLOADED",
          targetType: "COMPETITION",
          targetId: params.competitionId,
          beforeData: { hasBanner: oldKey !== null },
          afterData: { hasBanner: true, sha256: digest, contentType: image.contentType },
          correlationId: toAuditCorrelationId(correlationId),
        });
      });
    } catch (error) {
      await bestEffortDelete(deps.deleteObject, objectKey, params.competitionId);
      throw error;
    }

    if (oldKey !== null && oldKey !== objectKey) {
      await bestEffortDelete(deps.deleteObject, oldKey, params.competitionId);
    }

    return Response.json({
      uploaded: true,
      bannerUrl: `/api/v1/competitions/${encodeURIComponent(slug)}/banner`,
    });
  };
}

export function createDeleteOrganizerCompetitionBannerHandler(
  deps: OrganizerBannerDeps,
): ApiHandler<typeof deleteOrganizerCompetitionBannerEndpoint> {
  return async ({ request, params, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    let oldKey: string | null = null;
    await prisma.$transaction(async (tx) => {
      const { role, unitStatus } = await lockCompetitionForOrganizer(
        tx,
        principal,
        params.competitionId,
      );
      if (unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");

      const competition = await tx.competition.findUniqueOrThrow({
        where: { id: params.competitionId },
        select: { status: true, bannerFileKey: true },
      });
      if (!EDITABLE_BANNER_STATUSES.has(competition.status)) {
        throw new ApiError("CONFLICT", {
          message: "Chỉ xóa ảnh bìa khi cuộc thi ở trạng thái bản nháp hoặc đã công bố.",
        });
      }
      oldKey = competition.bannerFileKey;
      if (oldKey === null) return;
      await tx.competition.update({
        where: { id: params.competitionId },
        data: { bannerFileKey: null },
      });
      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: role,
        action: "COMPETITION_BANNER_REMOVED",
        targetType: "COMPETITION",
        targetId: params.competitionId,
        beforeData: { hasBanner: true },
        afterData: { hasBanner: false },
        correlationId: toAuditCorrelationId(correlationId),
      });
    });

    if (oldKey !== null) {
      await bestEffortDelete(deps.deleteObject, oldKey, params.competitionId);
    }
    return new Response(null, { status: 204 });
  };
}
