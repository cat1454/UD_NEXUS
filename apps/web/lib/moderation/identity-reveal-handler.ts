import { ApiError } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type PrismaClient } from "@ud-nexus/db";

import { authorizedApiRoute, type ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { getPrisma } from "@/lib/db";

import { revealModerationIdentityEndpoint } from "./identity-reveal-endpoint";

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
  authorizedSession?: ActiveSession,
): ApiHandler<typeof revealModerationIdentityEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = authorizedSession ?? (await requireAdminSession(prisma, request, now));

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

    return Response.json(identity, { headers: { "Cache-Control": "no-store" } });
  };
}

/** Xác thực trước khi đọc params và body để tránh đọc payload từ người không có quyền. */
export function createRevealModerationIdentityRoute(deps: IdentityRevealDeps) {
  return authorizedApiRoute(revealModerationIdentityEndpoint, async (request) => {
    const session = await requireAdminSession(deps.prisma(), request, deps.now());
    return createRevealModerationIdentityHandler(deps, session);
  });
}
