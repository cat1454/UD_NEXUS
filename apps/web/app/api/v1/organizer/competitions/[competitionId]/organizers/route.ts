import { apiRoute } from "@/lib/api/route";
import { listCompetitionOrganizersEndpoint } from "@/lib/organizer/competition-organizers/endpoints";
import { createListCompetitionOrganizersHandler } from "@/lib/organizer/competition-organizers/handlers";

export const GET = apiRoute(
  listCompetitionOrganizersEndpoint,
  createListCompetitionOrganizersHandler(),
);
