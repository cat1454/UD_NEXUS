// Logo và tệp minh chứng của đơn vị tổ chức (API-222 đến API-225).
import { createHash, randomUUID } from "node:crypto";

import { ApiError, assertUnitNotSuspended } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { fileVersion } from "@/lib/uploads/file-version";
import { encodeRfc3986Segment } from "@/lib/competitions/storage";
import { readBannerImageMultipart } from "@/lib/organizer/competitions/banner-upload";
import { unitLogoUrl } from "@/lib/organizer-units/files";
import { bestEffortDelete } from "@/lib/uploads/cleanup";
import { imageContentTypeFromKey } from "@/lib/uploads/image-content-type";

import type { OrganizerUnitDeps } from "./deps";
import type {
  deleteUnitLogoEndpoint,
  getUnitEvidenceEndpoint,
  getUnitLogoEndpoint,
  uploadUnitLogoEndpoint,
} from "./file-endpoints";
import { authenticate } from "./handlers";

/** Khóa đơn vị rồi kiểm Chủ trì, để thu hồi quyền hoặc tạm dừng không chen vào giữa lượt ghi. */
async function lockUnitForLogo(tx: Prisma.TransactionClient, unitId: string, userId: string) {
  const [unit] = await tx.$queryRaw<
    { status: string; suspendedAt: Date | null; logoFileKey: string | null }[]
  >`SELECT status, suspended_at AS "suspendedAt", logo_file_key AS "logoFileKey"
    FROM organizer_units WHERE id = ${unitId}::uuid FOR UPDATE`;
  const member = await tx.organizerMember.findUnique({
    where: { organizerUnitId_userId: { organizerUnitId: unitId, userId } },
    select: { role: true, revokedAt: true },
  });
  if (unit === undefined || member === null || member.revokedAt !== null) {
    throw new ApiError("NOT_FOUND");
  }
  if (member.role !== "LEAD") throw new ApiError("FORBIDDEN");
  if (unit.status !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
  assertUnitNotSuspended(unit.suspendedAt);
  return unit;
}

async function saveLogo(
  tx: Prisma.TransactionClient,
  {
    unitId,
    userId,
    key,
    sha256,
    correlationId,
  }: { unitId: string; userId: string; key: string | null; sha256?: string; correlationId: string },
): Promise<string | null> {
  const { logoFileKey: oldKey } = await lockUnitForLogo(tx, unitId, userId);
  if (key === null && oldKey === null) return null;
  await tx.organizerUnit.update({ where: { id: unitId }, data: { logoFileKey: key } });
  await appendAuditLog(tx, {
    actorId: userId,
    actorRole: "LEAD",
    action: key === null ? "ORGANIZER_UNIT_LOGO_REMOVED" : "ORGANIZER_UNIT_LOGO_UPLOADED",
    targetType: "ORGANIZER_UNIT",
    targetId: unitId,
    beforeData: { hasLogo: oldKey !== null },
    afterData: { hasLogo: key !== null, ...(sha256 === undefined ? {} : { sha256 }) },
    correlationId: toAuditCorrelationId(correlationId),
  });
  return oldKey;
}

export function createUploadUnitLogoHandler(
  deps: OrganizerUnitDeps,
): ApiHandler<typeof uploadUnitLogoEndpoint> {
  return async ({ request, params: { unitId }, correlationId }) => {
    const { prisma, session } = await authenticate(deps, request);
    const userId = session.user.id;
    // Kiểm quyền trước khi đọc tệp, rồi kiểm lại trong giao dịch ghi.
    await prisma.$transaction((tx) => lockUnitForLogo(tx, unitId, userId));
    const image = await readBannerImageMultipart(request);
    const key = `organizer-units/${unitId}/logo/${randomUUID()}.${image.ext}`;
    const sha256 = createHash("sha256").update(image.bytes).digest("hex");
    await deps.putObject(key, image.bytes, image.contentType);
    let oldKey: string | null;
    try {
      oldKey = await prisma.$transaction((tx) =>
        saveLogo(tx, { unitId, userId, key, sha256, correlationId }),
      );
    } catch (error) {
      await bestEffortDelete(deps.deleteObject, key, unitId, "API-222");
      throw error;
    }
    if (oldKey !== null) await bestEffortDelete(deps.deleteObject, oldKey, unitId, "API-222");
    return Response.json({ logoUrl: unitLogoUrl({ id: unitId, logoFileKey: key }) });
  };
}

export function createDeleteUnitLogoHandler(
  deps: OrganizerUnitDeps,
): ApiHandler<typeof deleteUnitLogoEndpoint> {
  return async ({ request, params: { unitId }, correlationId }) => {
    const { prisma, session } = await authenticate(deps, request);
    const userId = session.user.id;
    const oldKey = await prisma.$transaction((tx) =>
      saveLogo(tx, { unitId, userId, key: null, correlationId }),
    );
    if (oldKey !== null) await bestEffortDelete(deps.deleteObject, oldKey, unitId, "API-223");
    return new Response(null, { status: 204 });
  };
}

export function createGetUnitLogoHandler(
  deps: OrganizerUnitDeps,
): ApiHandler<typeof getUnitLogoEndpoint> {
  return async ({ params, query }) => {
    const unit = await deps.prisma().organizerUnit.findFirst({
      where: { id: params.unitId, status: "APPROVED" },
      select: { logoFileKey: true },
    });
    const key = unit?.logoFileKey ?? null;
    const bytes = key === null ? null : await deps.readObject(key);
    if (key === null || bytes === null) throw new ApiError("NOT_FOUND");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": imageContentTypeFromKey(key),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control":
          query.v === fileVersion(key) ? "public, max-age=604800, immutable" : "private, no-store",
      },
    });
  };
}

export function createGetUnitEvidenceHandler(
  deps: OrganizerUnitDeps,
): ApiHandler<typeof getUnitEvidenceEndpoint> {
  return async ({ request, params }) => {
    const { prisma, session } = await authenticate(deps, request);
    const member = { userId: session.user.id, revokedAt: null };
    const unit = await prisma.organizerUnit.findFirst({
      where: {
        id: params.unitId,
        ...(session.user.systemRole === "ADMIN"
          ? {}
          : {
              OR: [
                { members: { some: member } },
                { parent: { status: "APPROVED", members: { some: { ...member, role: "LEAD" } } } },
              ],
            }),
      },
      select: { evidenceFileKey: true, evidenceFileName: true },
    });
    const key = unit?.evidenceFileKey ?? null;
    const bytes = key === null ? null : await deps.readObject(key);
    if (key === null || bytes === null) throw new ApiError("NOT_FOUND");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": key.endsWith(".pdf") ? "application/pdf" : imageContentTypeFromKey(key),
        "Content-Disposition": `inline; filename*=UTF-8''${encodeRfc3986Segment(unit?.evidenceFileName ?? "minh-chung")}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    });
  };
}
