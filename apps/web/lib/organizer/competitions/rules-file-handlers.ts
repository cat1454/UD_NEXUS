import { createHash, randomUUID } from "node:crypto";

import { ApiError, ORGANIZER_MEMBER_ROLES, assertAccess, type Principal } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import type { uploadOrganizerCompetitionRulesFileEndpoint } from "./endpoints";
import { readRulesPdfMultipart } from "./rules-file-upload";

export interface OrganizerRulesFileDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly putObject: (key: string, bytes: Uint8Array) => Promise<void>;
  readonly deleteObject: (key: string) => Promise<void>;
  /** Must return true only after the scanner has confirmed the complete file is clean. */
  readonly scanPdf?: (bytes: Uint8Array) => Promise<boolean>;
}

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

async function assertUploadScope(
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
    if (competition.status !== "DRAFT") throw new ApiError("CONFLICT");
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
  console.error("[API-86] rules PDF cleanup failed after retries", {
    competitionId,
    objectKeySha256Prefix: keyDigest,
  });
}

export function createUploadOrganizerCompetitionRulesFileHandler(
  deps: OrganizerRulesFileDeps,
): ApiHandler<typeof uploadOrganizerCompetitionRulesFileEndpoint> {
  return async ({ request, params, correlationId }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());

    // Check scope before reading the multipart stream. Repeat the check after the S3 write.
    await assertUploadScope(prisma, params.competitionId, principal);
    const bytes = await readRulesPdfMultipart(request);
    if (deps.scanPdf === undefined) {
      throw new ApiError("INTERNAL_ERROR", {
        hint: "Dịch vụ quét mã độc cho tệp thể lệ chưa được cấu hình.",
      });
    }
    let clean: boolean;
    try {
      clean = await deps.scanPdf(bytes);
    } catch {
      throw new ApiError("INTERNAL_ERROR", {
        hint: "Dịch vụ quét mã độc chưa sẵn sàng. Vui lòng thử lại sau.",
      });
    }
    if (clean !== true) {
      throw new ApiError("INVALID_FILE_TYPE", {
        message: "Tệp không vượt qua kiểm tra an toàn.",
        hint: "Chọn PDF sạch và tải lại.",
      });
    }

    const objectKey = `competitions/${params.competitionId}/rules/${randomUUID()}.pdf`;
    await deps.putObject(objectKey, bytes);
    const digest = createHash("sha256").update(bytes).digest("hex");
    let oldKey: string | null = null;
    try {
      await prisma.$transaction(async (tx) => {
        const locked = await lockJudgingCompetition(tx, params.competitionId);
        const unitStatus = await lockUnit(tx, locked.organizerUnitId);
        const role = await lockMember(tx, locked.organizerUnitId, principal.userId);
        assertUnitMember(principal, locked.organizerUnitId, role);
        if (unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");

        const competition = await tx.competition.findUniqueOrThrow({
          where: { id: params.competitionId },
          select: { status: true, rulesFileKey: true },
        });
        if (competition.status !== "DRAFT") throw new ApiError("CONFLICT");
        oldKey = competition.rulesFileKey;
        await tx.competition.update({
          where: { id: params.competitionId },
          data: { rulesFileKey: objectKey },
        });
        await appendAuditLog(tx, {
          actorId: principal.userId,
          actorRole: role,
          action: "COMPETITION_RULES_FILE_UPLOADED",
          targetType: "COMPETITION",
          targetId: params.competitionId,
          beforeData: { rulesFileUploaded: competition.rulesFileKey !== null },
          afterData: {
            rulesFileUploaded: true,
            sizeBytes: bytes.byteLength,
            sha256: digest,
          },
          correlationId: toAuditCorrelationId(correlationId),
        });
      });
    } catch (error) {
      await bestEffortDelete(deps.deleteObject, objectKey, params.competitionId);
      throw error;
    }

    if (oldKey !== null && oldKey !== objectKey)
      await bestEffortDelete(deps.deleteObject, oldKey, params.competitionId);
    return Response.json({ uploaded: true });
  };
}
