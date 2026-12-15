import { ApiError, assertAccess, DROP_TRIAL_DURATION_MS } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { apiRoute } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { trialEndpoint } from "./trial-endpoint";

export function trialRoute(getDb: () => PrismaClient, clock = () => new Date()) {
  return apiRoute(trialEndpoint, async ({ request, params: { competitionId }, body }) => {
    const db = getDb();
    const { principal } = await requirePrincipal(db, request, clock());
    const session = await db.$transaction(async (tx) => {
      // Serialize requests for this competition without modifying its updatedAt.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${competitionId.toLowerCase()},69))`;
      const competition = await tx.competition.findUnique({
        where: { id: competitionId },
        select: { id: true, organizerUnitId: true, dropPrompt: true, status: true },
      });
      if (!competition) throw new ApiError("NOT_FOUND");
      assertAccess(principal, {
        scope: "competition",
        competition,
        systemRoles: ["ADMIN"],
        roles: ["LEAD", "COLLABORATOR"],
        isPublic: competition.status === "PUBLISHED",
      });
      if (competition.status === "DRAFT") throw new ApiError("NOT_FOUND");
      const promptSnapshot = body.prompt ?? competition.dropPrompt?.trim();
      if (!promptSnapshot)
        throw new ApiError("VALIDATION_ERROR", { hint: "Nhập đề bài cho phiên thử." });
      const now = clock().getTime();
      const startsAt = new Date(now + body.startsInSeconds * 1000);
      const conflict = await tx.dropSession.findFirst({
        where: {
          competitionId,
          OR: [
            {
              isTrial: true,
              startsAt: { gt: new Date(now - DROP_TRIAL_DURATION_MS) },
              status: { notIn: ["CLOSED", "POSTPONED"] },
            },
            { startsAt, batch: 0 },
          ],
        },
        select: { id: true },
      });
      if (conflict)
        throw new ApiError("CONFLICT", {
          hint: "Kiểm tra phiên thử đang chạy hoặc chọn thời điểm khác.",
        });
      const [created] = await tx.dropSession.createManyAndReturn({
        skipDuplicates: true,
        data: { competitionId, promptSnapshot, isTrial: true, startsAt, status: "COLLECTING" },
        select: { id: true, startsAt: true, status: true, isTrial: true },
      });
      if (!created) throw new ApiError("CONFLICT");
      return created;
    });
    const { id: sessionId, ...rest } = session;
    return Response.json({ sessionId, ...rest }, { status: 201 });
  });
}
