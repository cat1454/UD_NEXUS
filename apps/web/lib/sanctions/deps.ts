import { getPrisma } from "@/lib/db";

import type { SanctionDeps } from "./handlers";

export const sanctionDeps: SanctionDeps = {
  prisma: getPrisma,
  now: () => new Date(),
};
