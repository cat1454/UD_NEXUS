import { ApiError } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import type { createAppealEndpoint, listMySanctionsEndpoint } from "./endpoints";

export interface SanctionDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export function createAppealHandler(deps: SanctionDeps): ApiHandler<typeof createAppealEndpoint> {
  return async ({ request, params, body }) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { allowSuspended: true });
    const userId = session.userId;

    try {
      const result = await prisma.$transaction(async (tx) => {
        const sanction = await tx.sanction.findFirst({
          where: { id: params.sanctionId, userId },
          select: { id: true },
        });
        if (sanction === null) return { kind: "NOT_FOUND" as const };

        const existing = await tx.appeal.findUnique({
          where: { sanctionId: sanction.id },
          select: { id: true },
        });
        if (existing !== null) return { kind: "DUPLICATE" as const };

        const appeal = await tx.appeal.create({
          data: {
            sanctionId: sanction.id,
            userId,
            statement: body.explanation,
          },
          select: { id: true, status: true },
        });
        return { kind: "CREATED" as const, appeal };
      });

      if (result.kind === "NOT_FOUND") throw new ApiError("NOT_FOUND");
      if (result.kind === "DUPLICATE") throw new ApiError("APPEAL_ALREADY_SUBMITTED");
      return Response.json(
        { appealId: result.appeal.id, status: result.appeal.status },
        { status: 201, headers: { "cache-control": "no-store" } },
      );
    } catch (error) {
      // ux_appeals_sanction arbitrates two simultaneous inserts. The losing transaction rolls back.
      if (isUniqueViolation(error)) throw new ApiError("APPEAL_ALREADY_SUBMITTED");
      throw error;
    }
  };
}

export function createListMySanctionsHandler(
  deps: SanctionDeps,
): ApiHandler<typeof listMySanctionsEndpoint> {
  return async ({ request }) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { allowSuspended: true });
    const rows = await prisma.sanction.findMany({
      where: { userId: session.userId },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        level: true,
        reason: true,
        startsAt: true,
        endsAt: true,
        appeal: { select: { status: true } },
      },
    });
    return Response.json(
      rows.map((row) => ({
        sanctionId: row.id,
        level: row.level,
        reason: row.reason,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt?.toISOString() ?? null,
        appealStatus: row.appeal?.status ?? null,
      })),
      { headers: { "cache-control": "no-store" } },
    );
  };
}
