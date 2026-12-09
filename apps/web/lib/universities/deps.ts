import { getPrisma } from "@/lib/db";

import type { UniversityDeps } from "./handlers";

export const defaultUniversityDeps: UniversityDeps = {
  prisma: getPrisma,
};
