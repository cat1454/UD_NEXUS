import { apiRoute } from "@/lib/api/route";
import { withdrawTeamApplicationEndpoint } from "@/lib/teams/application-endpoints";
import { createWithdrawTeamApplicationHandler } from "@/lib/teams/application-handlers";
import { defaultTeamsDeps } from "@/lib/teams/deps";

// API-191 (T-424)
export const POST = apiRoute(
  withdrawTeamApplicationEndpoint,
  createWithdrawTeamApplicationHandler(defaultTeamsDeps),
);
