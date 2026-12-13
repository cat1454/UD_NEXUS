import { RATE_LIMIT_RULES } from "@ud-nexus/core";

import { apiRoute } from "@/lib/api/route";
import { defaultAuthDeps } from "@/lib/auth/deps";
import { oidcStartEndpoint } from "@/lib/auth/endpoints";
import { createOidcStartHandler } from "@/lib/auth/handlers";
import { defaultRateLimitDeps } from "@/lib/security/deps";
import { withIpRateLimit } from "@/lib/security/rate-limit";

// API-01 (T-013). Đăng nhập 10 lần/phút/IP (T-049).
export const GET = apiRoute(
  oidcStartEndpoint,
  withIpRateLimit(
    RATE_LIMIT_RULES.login,
    createOidcStartHandler(defaultAuthDeps),
    defaultRateLimitDeps,
  ),
);
