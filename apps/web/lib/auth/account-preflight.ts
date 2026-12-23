// Xác thực và đếm hạn mức trước khi đọc thân. Handler kiểm lại phiên sau khi đọc.
import type { RateLimitRule } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiRouteOptions } from "@/lib/api/route";
import { requireSession } from "./guard";
import { enforceUserRateLimit, type RateLimiter } from "@/lib/security/rate-limit";

export interface AccountPreflightDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly limiter: () => RateLimiter;
}

/** `beforeBody` cho route ghi: chưa đăng nhập thì 401, hết lượt thì 429, cả hai trước khi đọc thân. */
export function accountWritePreflight(
  rule: RateLimitRule,
  deps: AccountPreflightDeps,
): NonNullable<ApiRouteOptions["beforeBody"]> {
  return async (request, correlationId) => {
    const session = await requireSession(deps.prisma(), request, deps.now());
    await enforceUserRateLimit(deps.limiter(), rule, session.userId, correlationId);
  };
}
