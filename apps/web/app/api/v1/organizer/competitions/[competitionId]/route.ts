import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import { updateOrganizerCompetitionEndpoint } from "@/lib/organizer/competitions/endpoints";
import { createUpdateOrganizerCompetitionHandler } from "@/lib/organizer/competitions/handlers";

const deps = { prisma: getPrisma, now: () => new Date() };

export const PATCH = apiRoute(
  updateOrganizerCompetitionEndpoint,
  createUpdateOrganizerCompetitionHandler(deps),
);
