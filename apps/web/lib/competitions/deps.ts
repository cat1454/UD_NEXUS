import type { PrismaClient } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

export interface CompetitionPortalDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

export const defaultCompetitionPortalDeps: CompetitionPortalDeps = {
  prisma: getPrisma,
  now: () => new Date(),
};
