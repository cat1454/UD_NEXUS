import { recordUnitReview } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

export const defaultChildUnitDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  recordReview: recordUnitReview,
};

export type ChildUnitDeps = typeof defaultChildUnitDeps;
