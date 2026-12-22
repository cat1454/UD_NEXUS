import { createHash, randomUUID } from "node:crypto";

import { ApiError, ORGANIZER_MEMBER_ROLES, assertAccess, type Principal } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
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

function currentMemberPrincipal(principal: Principal, unitId: string, role: string | null) {
  const activeRole = ORGANIZER_MEMBER_ROLES.find((candidate) => candidate === role);
  return {
    ...principal,
    grants: {
      ...principal.grants,
      organizerUnits: [
        ...principal.grants.organizerUnits.filter((grant) => grant.organizerUnitId !== unitId),
        ...(activeRole === undefined ? [] : [{ organizerUnitId: unitId, role: activeRole }]),
      ],
    },
  };
}

async function lockUnit(tx: Prisma.TransactionClient, unitId: string): Promise<string> {
  const [unit] = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT id, status FROM organizer_units WHERE id = ${unitId}::uuid FOR UPDATE
  `;
  if (unit === undefined) throw new ApiError("NOT_FOUND");
  return unit.status;
}

async function lockMember(
  tx: Prisma.TransactionClient,
  unitId: string,
  userId: string,
): Promise<string | null> {
  await tx.$queryRaw`
    SELECT user_id FROM organizer_members
    WHERE organizer_unit_id = ${unitId}::uuid AND user_id = ${userId}::uuid
    FOR UPDATE
  `;
  const membership = await tx.organizerMember.findUnique({
    where: { organizerUnitId_userId: { organizerUnitId: unitId, userId } },
    select: { role: true, revokedAt: true },
  });
  return membership?.revokedAt === null ? membership.role : null;
}

function assertUnitMember(principal: Principal, unitId: string, role: string | null): void {
  assertAccess(currentMemberPrincipal(principal, unitId, role), {
    scope: "organizerUnit",
    organizerUnitId: unitId,
    roles: ORGANIZER_MEMBER_ROLES,
  });
}

async function assertBannerScope(
  prisma: PrismaClient,
  competitionId: string,
  principal: Principal,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const locked = await lockJudgingCompetition(tx, competitionId);
    const unitStatus = await lockUnit(tx, locked.organizerUnitId);
    const role = await lockMember(tx, locked.organizerUnitId, principal.userId);
    assertUnitMember(principal, locked.organizerUnitId, role);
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
        const locked = await lockJudgingCompetition(tx, params.competitionId);
        const unitStatus = await lockUnit(tx, locked.organizerUnitId);
        const role = await lockMember(tx, locked.organizerUnitId, principal.userId);
        assertUnitMember(principal, locked.organizerUnitId, role);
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
      const locked = await lockJudgingCompetition(tx, params.competitionId);
      const unitStatus = await lockUnit(tx, locked.organizerUnitId);
      const role = await lockMember(tx, locked.organizerUnitId, principal.userId);
      assertUnitMember(principal, locked.organizerUnitId, role);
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
