import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { publishOrganizerCompetitionEndpoint } from "@/lib/organizer/competitions/endpoints";
import { createPublishOrganizerCompetitionHandler } from "@/lib/organizer/competitions/handlers";

const deps = { prisma: getPrisma, now: () => new Date() };

export const POST = apiRoute(
  publishOrganizerCompetitionEndpoint,
  createPublishOrganizerCompetitionHandler(deps),
);
