import { apiRoute } from "@/lib/api/route";
import { listMyTeamApplicationsEndpoint } from "@/lib/teams/application-endpoints";
import { createListMyTeamApplicationsHandler } from "@/lib/teams/application-handlers";
import { defaultTeamsDeps } from "@/lib/teams/deps";

// API-190 (T-424)
export const GET = apiRoute(
  listMyTeamApplicationsEndpoint,
  createListMyTeamApplicationsHandler(defaultTeamsDeps),
);
