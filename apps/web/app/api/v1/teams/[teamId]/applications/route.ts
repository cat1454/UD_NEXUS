import { apiRoute } from "@/lib/api/route";
import { listTeamApplicationsEndpoint } from "@/lib/teams/application-endpoints";
import { createListTeamApplicationsHandler } from "@/lib/teams/application-handlers";
import { defaultTeamsDeps } from "@/lib/teams/deps";

// API-189 (T-424)
export const GET = apiRoute(
  listTeamApplicationsEndpoint,
  createListTeamApplicationsHandler(defaultTeamsDeps),
);
