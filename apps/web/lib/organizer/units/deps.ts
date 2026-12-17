import type { PrismaClient } from "@ud-nexus/db";
import { getPrisma } from "@/lib/db";

export interface OrganizerUnitDeps {
  prisma: () => PrismaClient;
  now: () => Date;
}
export const organizerUnitDeps: OrganizerUnitDeps = { prisma: getPrisma, now: () => new Date() };
