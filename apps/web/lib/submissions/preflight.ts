// Kiểm tra trước khi đọc thân request của thao tác ghi bài nộp (M-1, M-3 của T-112): phiên hợp lệ rồi
// hạn mức theo tài khoản. Giữ phiên đã xác thực theo đúng đối tượng Request để handler không phải truy vấn
// bảng auth_sessions lần thứ hai.
import type { RateLimitRule } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiRouteOptions } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { enforceUserRateLimit, type RateLimiter } from "@/lib/security/rate-limit";

export interface SubmissionPreflightDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly limiter: () => RateLimiter;
}

const preflightSessions = new WeakMap<Request, ActiveSession>();

/** Lấy và giải phóng phiên đã xác thực ở bước `beforeBody` (tránh gọi `requireSession` hai lần). */
export function consumePreflightSession(request: Request): ActiveSession | undefined {
  const session = preflightSessions.get(request);
  if (session !== undefined) preflightSessions.delete(request);
  return session;
}

export function submissionWritePreflight(
  rule: RateLimitRule,
  deps: SubmissionPreflightDeps,
): NonNullable<ApiRouteOptions["beforeBody"]> {
  return async (request, correlationId) => {
    const session = await requireSession(deps.prisma(), request, deps.now());
    await enforceUserRateLimit(deps.limiter(), rule, session.userId, correlationId);
    preflightSessions.set(request, session);
  };
}
