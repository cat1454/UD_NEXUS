import { getPrisma } from "@/lib/db";
import { defaultRateLimitDeps } from "@/lib/security/deps";

import type { PublicLandingDeps } from "./handlers";

export const defaultPublicLandingDeps: PublicLandingDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  rateLimit: defaultRateLimitDeps,
};
