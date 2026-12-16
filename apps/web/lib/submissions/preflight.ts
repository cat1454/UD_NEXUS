// Xác thực và đếm hạn mức trước khi đọc thân. Handler kiểm lại phiên sau khi đọc.
import type { RateLimitRule } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiRouteOptions } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { enforceUserRateLimit, type RateLimiter } from "@/lib/security/rate-limit";

export interface SubmissionPreflightDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly limiter: () => RateLimiter;
}

export function submissionWritePreflight(
  rule: RateLimitRule,
  deps: SubmissionPreflightDeps,
): NonNullable<ApiRouteOptions["beforeBody"]> {
  return async (request, correlationId) => {
    const session = await requireSession(deps.prisma(), request, deps.now());
    await enforceUserRateLimit(deps.limiter(), rule, session.userId, correlationId);
  };
}
