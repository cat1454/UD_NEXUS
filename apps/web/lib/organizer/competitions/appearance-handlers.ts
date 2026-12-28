import { createHash, randomUUID } from "node:crypto";

import { ApiError, type Principal } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma } from "@ud-nexus/db";

import { lockCompetitionForOrganizer } from "@/lib/access/competition-organizer";
import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import {
  APPEARANCE_ASSET_COLUMNS,
  COMPETITION_APPEARANCE_SELECT,
  competitionAppearance,
} from "@/lib/competitions/appearance";

import type {
  deleteCompetitionAppearanceAssetEndpoint,
  updateCompetitionAppearanceEndpoint,
  uploadCompetitionAppearanceAssetEndpoint,
} from "./appearance-endpoints";
import { bestEffortDelete } from "@/lib/uploads/cleanup";

import type { OrganizerBannerDeps } from "./banner-handlers";
import { readBannerImageMultipart } from "./banner-upload";

const SELECT = { slug: true, status: true, ...COMPETITION_APPEARANCE_SELECT } as const;

/** Khóa cuộc thi, kiểm quyền rồi trả giao diện hiện tại. */
async function lockEditableAppearance(
  tx: Prisma.TransactionClient,
  principal: Principal,
  competitionId: string,
) {
  const { role, unitStatus } = await lockCompetitionForOrganizer(tx, principal, competitionId);
  if (unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
  const row = await tx.competition.findUniqueOrThrow({
    where: { id: competitionId },
    select: SELECT,
  });
  if (row.status === "ARCHIVED") {
    throw new ApiError("CONFLICT", { message: "Cuộc thi đã lưu trữ nên không đổi giao diện." });
  }
  return { role, row };
}

export function createUpdateCompetitionAppearanceHandler(
  deps: OrganizerBannerDeps,
): ApiHandler<typeof updateCompetitionAppearanceEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const saved = await prisma.$transaction(async (tx) => {
      const { role, row } = await lockEditableAppearance(tx, principal, params.competitionId);
      const next = await tx.competition.update({
        where: { id: params.competitionId },
        data: { themeColor: body.themeColor, prizeEmblem: body.prizeEmblem },
        select: SELECT,
      });
      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: role,
        action: "COMPETITION_APPEARANCE_UPDATED",
        targetType: "COMPETITION",
        targetId: params.competitionId,
        beforeData: { themeColor: row.themeColor, prizeEmblem: row.prizeEmblem },
        afterData: { themeColor: next.themeColor, prizeEmblem: next.prizeEmblem },
        correlationId: toAuditCorrelationId(correlationId),
      });
      return next;
    });
    return Response.json(competitionAppearance(saved));
  };
}

export function createUploadCompetitionAppearanceAssetHandler(
  deps: OrganizerBannerDeps,
): ApiHandler<typeof uploadCompetitionAppearanceAssetEndpoint> {
  return async ({ request, params, correlationId }) => {
    const { competitionId, asset } = params;
    const column = APPEARANCE_ASSET_COLUMNS[asset];
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    // Kiểm quyền trước khi đọc tệp, rồi kiểm lại trong giao dịch ghi.
    await prisma.$transaction((tx) => lockEditableAppearance(tx, principal, competitionId));
    const image = await readBannerImageMultipart(request);
    const objectKey = `competitions/${competitionId}/${asset}/${randomUUID()}.${image.ext}`;
    await deps.putObject(objectKey, image.bytes, image.contentType);

    let result: { readonly oldKey: string | null; readonly saved: AppearanceRow };
    try {
      result = await prisma.$transaction(async (tx) => {
        const { role, row } = await lockEditableAppearance(tx, principal, competitionId);
        const saved = await tx.competition.update({
          where: { id: competitionId },
          data: { [column]: objectKey },
          select: SELECT,
        });
        await appendAuditLog(tx, {
          actorId: principal.userId,
          actorRole: role,
          action: "COMPETITION_APPEARANCE_ASSET_UPLOADED",
          targetType: "COMPETITION",
          targetId: competitionId,
          beforeData: { asset, hasImage: row[column] !== null },
          afterData: {
            asset,
            hasImage: true,
            sha256: createHash("sha256").update(image.bytes).digest("hex"),
            contentType: image.contentType,
          },
          correlationId: toAuditCorrelationId(correlationId),
        });
        return { oldKey: row[column], saved };
      });
    } catch (error) {
      await bestEffortDelete(deps.deleteObject, objectKey, competitionId, "API-219");
      throw error;
    }
    if (result.oldKey !== null) {
      await bestEffortDelete(deps.deleteObject, result.oldKey, competitionId, "API-219");
    }
    return Response.json(competitionAppearance(result.saved));
  };
}

type AppearanceRow = Prisma.CompetitionGetPayload<{ select: typeof SELECT }>;

export function createDeleteCompetitionAppearanceAssetHandler(
  deps: OrganizerBannerDeps,
): ApiHandler<typeof deleteCompetitionAppearanceAssetEndpoint> {
  return async ({ request, params, correlationId }) => {
    const { competitionId, asset } = params;
    const column = APPEARANCE_ASSET_COLUMNS[asset];
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const oldKey = await prisma.$transaction(async (tx) => {
      const { role, row } = await lockEditableAppearance(tx, principal, competitionId);
      if (row[column] === null) return null;
      await tx.competition.update({ where: { id: competitionId }, data: { [column]: null } });
      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: role,
        action: "COMPETITION_APPEARANCE_ASSET_REMOVED",
        targetType: "COMPETITION",
        targetId: competitionId,
        beforeData: { asset, hasImage: true },
        afterData: { asset, hasImage: false },
        correlationId: toAuditCorrelationId(correlationId),
      });
      return row[column];
    });
    if (oldKey !== null)
      await bestEffortDelete(deps.deleteObject, oldKey, competitionId, "API-220");
    return new Response(null, { status: 204 });
  };
}
