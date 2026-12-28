import { RATE_LIMIT_RULES } from "@ud-nexus/core";

import { accountWritePreflight } from "@/lib/auth/account-preflight";
import { defaultRateLimitDeps } from "@/lib/security/deps";

import { organizerUnitDeps } from "./deps";

/** Kiểm phiên và đếm lượt trước khi đọc tệp của API-77, API-78, API-222. */
export const unitProfilePreflight = accountWritePreflight(RATE_LIMIT_RULES.unitProfile, {
  prisma: organizerUnitDeps.prisma,
  now: organizerUnitDeps.now,
  limiter: defaultRateLimitDeps.limiter,
});
