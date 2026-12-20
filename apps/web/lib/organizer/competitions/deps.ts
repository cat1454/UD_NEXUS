import { getPrisma } from "@/lib/db";
export const organizerCompetitionDeps = { prisma: getPrisma, now: () => new Date() };
