import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import {
  createOrganizerCompetitionEndpoint,
  listOrganizerCompetitionsEndpoint,
} from "@/lib/organizer/competitions/endpoints";
import {
  createCreateOrganizerCompetitionHandler,
  createListOrganizerCompetitionsHandler,
} from "@/lib/organizer/competitions/handlers";

const deps = { prisma: getPrisma, now: () => new Date() };

export const GET = apiRoute(
  listOrganizerCompetitionsEndpoint,
  createListOrganizerCompetitionsHandler(deps),
);
export const POST = apiRoute(
  createOrganizerCompetitionEndpoint,
  createCreateOrganizerCompetitionHandler(deps),
);
