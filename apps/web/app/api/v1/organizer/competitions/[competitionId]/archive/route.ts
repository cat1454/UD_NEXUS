import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { archiveOrganizerCompetitionEndpoint } from "@/lib/organizer/competitions/endpoints";
import { createArchiveOrganizerCompetitionHandler } from "@/lib/organizer/competitions/handlers";

const deps = { prisma: getPrisma, now: () => new Date() };

export const POST = apiRoute(
  archiveOrganizerCompetitionEndpoint,
  createArchiveOrganizerCompetitionHandler(deps),
);
