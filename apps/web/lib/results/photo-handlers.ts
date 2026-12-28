// Ảnh đội đạt giải trên trang kết quả công khai (API-226 đến API-229).
import { createHash, randomUUID } from "node:crypto";

import {
  ApiError,
  ORGANIZER_MEMBER_ROLES,
  assertAccess,
  assertUnitNotSuspended,
  type Principal,
} from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";
import { findRoundScope } from "@ud-nexus/results-publisher";

import { lockCompetitionForOrganizer } from "@/lib/access/competition-organizer";
import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { PUBLIC_COMPETITION_STATUSES } from "@/lib/competitions/endpoints";
import { readBannerImageMultipart } from "@/lib/organizer/competitions/banner-upload";
import { bestEffortDelete } from "@/lib/uploads/cleanup";
import { fileVersion } from "@/lib/uploads/file-version";
import { imageContentTypeFromKey } from "@/lib/uploads/image-content-type";

import type {
  deleteResultPhotoEndpoint,
  getResultPhotoEndpoint,
  listResultPhotosEndpoint,
  uploadResultPhotoEndpoint,
} from "./photo-endpoints";
import { resultPhotoUrl } from "./photo-url";

export interface ResultPhotoDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly putObject: (key: string, bytes: Uint8Array, contentType: string) => Promise<void>;
  readonly readObject: (key: string) => Promise<Uint8Array | null>;
  readonly deleteObject: (key: string) => Promise<void>;
}

const MEDALS = ["GOLD", "SILVER", "BRONZE"] as const;
const AWARDED_PUBLIC = { status: "PUBLISHED", outcome: "AWARDED" } as const;

export function createListResultPhotosHandler(
  deps: ResultPhotoDeps,
): ApiHandler<typeof listResultPhotosEndpoint> {
  return async ({ request, params: { roundId } }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const scope = await findRoundScope(prisma, roundId);
    if (scope === null) throw new ApiError("NOT_FOUND");
    assertAccess(principal, {
      scope: "competitionOrganizer",
      competition: { id: scope.competitionId, organizerUnitId: scope.organizerUnitId },
      roles: ORGANIZER_MEMBER_ROLES,
    });
    const rows = await prisma.competitionResult.findMany({
      where: { roundId, ...AWARDED_PUBLIC },
      select: {
        id: true,
        photoKey: true,
        awardTitle: true,
        medal: true,
        team: { select: { name: true } },
        competition: { select: { slug: true } },
      },
    });
    const items = [...rows]
      .sort((a, b) => a.team.name.localeCompare(b.team.name, "vi"))
      .map((row) => ({
        resultId: row.id,
        teamName: row.team.name,
        awardTitle: row.awardTitle,
        medal: MEDALS.find((medal) => medal === row.medal) ?? null,
        photoUrl: resultPhotoUrl(row.competition.slug, row),
      }));
    return Response.json({ items }, { headers: { "Cache-Control": "private, no-store" } });
  };
}

interface PhotoTarget {
  readonly roundId: string;
  readonly resultId: string;
}

/** Khóa cuộc thi, kiểm quyền BTC rồi trả kết quả; vòng và kết quả phải thuộc nhau. */
async function lockResult(
  tx: Prisma.TransactionClient,
  principal: Principal,
  { roundId, resultId }: PhotoTarget,
) {
  const result = await tx.competitionResult.findFirst({
    where: { id: resultId, roundId },
    select: { competitionId: true },
  });
  if (result === null) throw new ApiError("NOT_FOUND");
  const { role, unitSuspendedAt } = await lockCompetitionForOrganizer(
    tx,
    principal,
    result.competitionId,
  );
  // Đọc lại sau khi khóa: lượt ghi khác có thể vừa đổi ảnh.
  const row = await tx.competitionResult.findUniqueOrThrow({
    where: { id: resultId },
    select: {
      id: true,
      status: true,
      outcome: true,
      photoKey: true,
      competition: { select: { slug: true, status: true } },
    },
  });
  return { role, row, unitSuspendedAt };
}

async function lockUploadableResult(
  tx: Prisma.TransactionClient,
  principal: Principal,
  target: PhotoTarget,
) {
  const locked = await lockResult(tx, principal, target);
  assertUnitNotSuspended(locked.unitSuspendedAt);
  const { row } = locked;
  if (row.status !== AWARDED_PUBLIC.status) {
    throw new ApiError("CONFLICT", { message: "Công bố kết quả rồi mới thêm được ảnh đội." });
  }
  if (row.outcome !== AWARDED_PUBLIC.outcome) {
    throw new ApiError("CONFLICT", { message: "Chỉ đội đạt giải mới có ảnh trên trang kết quả." });
  }
  if (row.competition.status === "ARCHIVED") {
    throw new ApiError("CONFLICT", {
      message: "Cuộc thi đã lưu trữ nên không thêm hoặc thay được ảnh.",
    });
  }
  return locked;
}

interface PhotoAudit {
  readonly userId: string;
  readonly role: string;
  readonly resultId: string;
  readonly hadPhoto: boolean;
  readonly sha256?: string;
  readonly correlationId: string;
}

function auditPhoto(tx: Prisma.TransactionClient, audit: PhotoAudit) {
  const isUpload = audit.sha256 !== undefined;
  return appendAuditLog(tx, {
    actorId: audit.userId,
    actorRole: audit.role,
    action: isUpload ? "RESULT_PHOTO_UPLOADED" : "RESULT_PHOTO_REMOVED",
    targetType: "COMPETITION_RESULT",
    targetId: audit.resultId,
    beforeData: { hasPhoto: audit.hadPhoto },
    afterData: { hasPhoto: isUpload, ...(isUpload ? { sha256: audit.sha256 } : {}) },
    correlationId: toAuditCorrelationId(audit.correlationId),
  });
}

export function createUploadResultPhotoHandler(
  deps: ResultPhotoDeps,
): ApiHandler<typeof uploadResultPhotoEndpoint> {
  return async ({ request, params, correlationId }) => {
    const { resultId } = params;
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    // Kiểm quyền trước khi đọc tệp, rồi kiểm lại trong giao dịch ghi.
    await prisma.$transaction((tx) => lockUploadableResult(tx, principal, params));
    const image = await readBannerImageMultipart(request);
    const photoKey = `results/${resultId}/photo/${randomUUID()}.${image.ext}`;
    const sha256 = createHash("sha256").update(image.bytes).digest("hex");
    await deps.putObject(photoKey, image.bytes, image.contentType);

    let previous: { readonly oldKey: string | null; readonly slug: string };
    try {
      previous = await prisma.$transaction(async (tx) => {
        const { role, row } = await lockUploadableResult(tx, principal, params);
        await tx.competitionResult.update({ where: { id: resultId }, data: { photoKey } });
        await auditPhoto(tx, {
          userId: principal.userId,
          role,
          resultId,
          hadPhoto: row.photoKey !== null,
          sha256,
          correlationId,
        });
        return { oldKey: row.photoKey, slug: row.competition.slug };
      });
    } catch (error) {
      await bestEffortDelete(deps.deleteObject, photoKey, resultId, "API-227");
      throw error;
    }
    if (previous.oldKey !== null) {
      await bestEffortDelete(deps.deleteObject, previous.oldKey, resultId, "API-227");
    }
    return Response.json({ photoUrl: resultPhotoUrl(previous.slug, { id: resultId, photoKey }) });
  };
}

export function createDeleteResultPhotoHandler(
  deps: ResultPhotoDeps,
): ApiHandler<typeof deleteResultPhotoEndpoint> {
  return async ({ request, params, correlationId }) => {
    const { resultId } = params;
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const oldKey = await prisma.$transaction(async (tx) => {
      const { role, row } = await lockResult(tx, principal, params);
      if (row.photoKey === null) return null;
      await tx.competitionResult.update({ where: { id: resultId }, data: { photoKey: null } });
      await auditPhoto(tx, {
        userId: principal.userId,
        role,
        resultId,
        hadPhoto: true,
        correlationId,
      });
      return row.photoKey;
    });
    if (oldKey !== null) await bestEffortDelete(deps.deleteObject, oldKey, resultId, "API-228");
    return new Response(null, { status: 204 });
  };
}

export function createGetResultPhotoHandler(
  deps: Pick<ResultPhotoDeps, "prisma" | "readObject">,
): ApiHandler<typeof getResultPhotoEndpoint> {
  return async ({ params, query }) => {
    const result = await deps.prisma().competitionResult.findFirst({
      where: {
        id: params.resultId,
        ...AWARDED_PUBLIC,
        competition: { slug: params.slug, status: { in: [...PUBLIC_COMPETITION_STATUSES] } },
      },
      select: { photoKey: true },
    });
    const key = result?.photoKey ?? null;
    const bytes = key === null ? null : await deps.readObject(key);
    if (key === null || bytes === null) throw new ApiError("NOT_FOUND");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": imageContentTypeFromKey(key),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control":
          query.v === fileVersion(key) ? "public, max-age=3600" : "private, no-store",
      },
    });
  };
}
