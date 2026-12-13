import { apiRoute } from "@/lib/api/route";
import { defaultTeamsDeps } from "@/lib/teams/deps";
import { regenerateTeamInviteCodeEndpoint } from "@/lib/teams/endpoints";
import { createRegenerateTeamInviteCodeHandler } from "@/lib/teams/handlers";

// API-23 (T-021)
export const POST = apiRoute(
  regenerateTeamInviteCodeEndpoint,
  createRegenerateTeamInviteCodeHandler(defaultTeamsDeps),
);
