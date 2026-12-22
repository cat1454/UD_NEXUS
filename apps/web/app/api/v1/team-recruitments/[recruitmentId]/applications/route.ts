import { apiRoute } from "@/lib/api/route";
import { submitTeamApplicationEndpoint } from "@/lib/teams/application-endpoints";
import { createSubmitTeamApplicationHandler } from "@/lib/teams/application-handlers";
import { defaultTeamsDeps } from "@/lib/teams/deps";

// API-188 (T-424)
export const POST = apiRoute(
  submitTeamApplicationEndpoint,
  createSubmitTeamApplicationHandler(defaultTeamsDeps),
);
