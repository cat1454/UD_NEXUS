import type { ReportDeps } from "./handlers";

import { getPrisma } from "@/lib/db";
import { defaultRateLimitDeps } from "@/lib/security/deps";

export const reportDeps: ReportDeps = {
  prisma: getPrisma,
  limiter: defaultRateLimitDeps.limiter,
  now: () => new Date(),
};
