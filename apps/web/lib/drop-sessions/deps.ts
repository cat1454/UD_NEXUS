import type { PrismaClient } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

export interface DropSessionListDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

export const defaultDropSessionListDeps: DropSessionListDeps = {
  prisma: getPrisma,
  now: () => new Date(),
};
