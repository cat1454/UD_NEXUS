import { apiRoute } from "@/lib/api/route";
import { organizerCompetitionDeps } from "@/lib/organizer/competitions/deps";
import { updateOrganizerCompetitionEndpoint } from "@/lib/organizer/competitions/endpoints";
import { createUpdateOrganizerCompetitionHandler } from "@/lib/organizer/competitions/handlers";

export const PATCH = apiRoute(updateOrganizerCompetitionEndpoint, createUpdateOrganizerCompetitionHandler(organizerCompetitionDeps));
