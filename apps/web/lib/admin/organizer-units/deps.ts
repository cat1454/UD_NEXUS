import { getPrisma } from "@/lib/db";

export const defaultAdminOrganizerUnitDeps = {
  prisma: getPrisma,
  now: () => new Date(),
};

export type AdminOrganizerUnitDeps = typeof defaultAdminOrganizerUnitDeps;
