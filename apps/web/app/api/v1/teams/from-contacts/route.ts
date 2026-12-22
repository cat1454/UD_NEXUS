import { apiRoute } from "@/lib/api/route";
import { defaultTeamsDeps } from "@/lib/teams/deps";
import { createTeamFromContactEndpoint } from "@/lib/teams/endpoints";
import { createTeamFromContactHandler } from "@/lib/teams/from-contacts";

// API-68 (T-123)
export const POST = apiRoute(
  createTeamFromContactEndpoint,
  createTeamFromContactHandler(defaultTeamsDeps),
);
