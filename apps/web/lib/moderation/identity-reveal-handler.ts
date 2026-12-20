import { ApiError } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";

import type { revealModerationIdentityEndpoint } from "./identity-reveal-endpoint";

export interface IdentityRevealDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly recordAudit: typeof appendAuditLog;
}

export const defaultIdentityRevealDeps: IdentityRevealDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  recordAudit: appendAuditLog,
};

export function createRevealModerationIdentityHandler(
  deps: IdentityRevealDeps,
): ApiHandler<typeof revealModerationIdentityEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireAdminSession(prisma, request, now);

    const identity = await prisma.$transaction(async (tx) => {
      const report = await tx.moderationReport.findUnique({
        where: { id: params.reportId },
        select: {
          id: true,
          targetUser: {
            select: {
              id: true,
              fullName: true,
              university: { select: { name: true } },
            },
          },
        },
      });
      if (report === null) throw new ApiError("NOT_FOUND");

      await deps.recordAudit(tx, {
        actorId: session.user.id,
        actorRole: session.user.systemRole,
        action: "IDENTITY_VIEWED",
        targetType: "MODERATION_REPORT",
        targetId: report.id,
        reason: body.reason,
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      });

      return {
        userId: report.targetUser.id,
        displayName: report.targetUser.fullName,
        university: report.targetUser.university?.name ?? null,
      };
    });

    return Response.json(identity);
  };
}
