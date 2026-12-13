import { apiRoute } from "@/lib/api/route";
import { defaultTeamsDeps } from "@/lib/teams/deps";
import { getTeamSpaceEndpoint } from "@/lib/teams/endpoints";
import { createGetTeamSpaceHandler } from "@/lib/teams/handlers";

// API-22 (T-021)
export const GET = apiRoute(getTeamSpaceEndpoint, createGetTeamSpaceHandler(defaultTeamsDeps));
