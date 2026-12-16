// Kiểm tra trước khi đọc thân request của thao tác ghi bài nộp (M-1, M-3 của T-112): phiên hợp lệ rồi
// hạn mức theo tài khoản. Handler vẫn tự xác thực lại và kiểm quyền thành viên đội trong giao dịch.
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
