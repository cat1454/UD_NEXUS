import { apiRoute } from "@/lib/api/route";
import { defaultTeamsDeps } from "@/lib/teams/deps";
import { createTeamEndpoint } from "@/lib/teams/endpoints";
import { createCreateTeamHandler } from "@/lib/teams/handlers";

// API-21 (T-021)
export const POST = apiRoute(createTeamEndpoint, createCreateTeamHandler(defaultTeamsDeps));
