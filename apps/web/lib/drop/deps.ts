import { getPrisma } from "@/lib/db";

import type { DropDeps } from "./handlers";

export const defaultDropDeps: DropDeps = {
  prisma: getPrisma,
  now: () => new Date(),
};
