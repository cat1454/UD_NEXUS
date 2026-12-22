import { createHash, randomUUID } from "node:crypto";

import { ApiError, type Principal } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { lockCompetitionForOrganizer } from "@/lib/access/competition-organizer";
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

async function assertUploadScope(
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
        const { role, unitStatus } = await lockCompetitionForOrganizer(
          tx,
          principal,
          params.competitionId,
        );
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
