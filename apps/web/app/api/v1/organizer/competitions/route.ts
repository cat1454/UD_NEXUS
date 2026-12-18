import { apiRoute } from "@/lib/api/route";
import { organizerCompetitionDeps } from "@/lib/organizer/competitions/deps";
import { createOrganizerCompetitionEndpoint, listOrganizerCompetitionsEndpoint } from "@/lib/organizer/competitions/endpoints";
import { createCreateOrganizerCompetitionHandler, createListOrganizerCompetitionsHandler } from "@/lib/organizer/competitions/handlers";

export const GET = apiRoute(listOrganizerCompetitionsEndpoint, createListOrganizerCompetitionsHandler(organizerCompetitionDeps));
export const POST = apiRoute(createOrganizerCompetitionEndpoint, createCreateOrganizerCompetitionHandler(organizerCompetitionDeps));
