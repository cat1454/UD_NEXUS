import type { PrismaClient } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

export interface ResearchDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly lockTimeoutMs: number;
}

export const defaultResearchDeps: ResearchDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  lockTimeoutMs: 3_500,
};
