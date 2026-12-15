import { getPrisma } from "@/lib/db";

import type { PublicResultsDeps } from "./public-handler";

export const defaultPublicResultsDeps: PublicResultsDeps = { prisma: getPrisma };
