import { organizerCompetitionStatsEndpoint } from "@/lib/organizer/competition-stats/endpoints";
import { getOrganizerCompetitionStatsHandler } from "@/lib/organizer/competition-stats/handlers";
import { apiRoute } from "@/lib/api/route";

export const GET = apiRoute(organizerCompetitionStatsEndpoint, getOrganizerCompetitionStatsHandler);
