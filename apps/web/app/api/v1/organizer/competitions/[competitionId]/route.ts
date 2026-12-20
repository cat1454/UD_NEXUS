import { apiRoute } from "@/lib/api/route";
import { getPrisma } from "@/lib/db";
import {
  deleteOrganizerCompetitionEndpoint,
  getOrganizerCompetitionEndpoint,
  updateOrganizerCompetitionEndpoint,
} from "@/lib/organizer/competitions/endpoints";
import {
  createDeleteOrganizerCompetitionHandler,
  createGetOrganizerCompetitionHandler,
  createUpdateOrganizerCompetitionHandler,
} from "@/lib/organizer/competitions/handlers";

const deps = { prisma: getPrisma, now: () => new Date() };

export const PATCH = apiRoute(
  updateOrganizerCompetitionEndpoint,
  createUpdateOrganizerCompetitionHandler(deps),
);

export const GET = apiRoute(
  getOrganizerCompetitionEndpoint,
  createGetOrganizerCompetitionHandler(deps),
);

export const DELETE = apiRoute(
  deleteOrganizerCompetitionEndpoint,
  createDeleteOrganizerCompetitionHandler(deps),
);
