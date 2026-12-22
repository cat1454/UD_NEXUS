import { apiRoute } from "@/lib/api/route";
import { decideTeamApplicationEndpoint } from "@/lib/teams/application-endpoints";
import { createDecideTeamApplicationHandler } from "@/lib/teams/application-handlers";
import { defaultTeamsDeps } from "@/lib/teams/deps";

// API-192 (T-424)
export const POST = apiRoute(
  decideTeamApplicationEndpoint,
  createDecideTeamApplicationHandler(defaultTeamsDeps),
);
