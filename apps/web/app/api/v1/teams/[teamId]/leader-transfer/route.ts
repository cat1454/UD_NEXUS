import { apiRoute } from "@/lib/api/route";
import { defaultTeamsDeps } from "@/lib/teams/deps";
import { transferTeamLeaderEndpoint } from "@/lib/teams/endpoints";
import { createTransferTeamLeaderHandler } from "@/lib/teams/membership-handlers";

export const POST = apiRoute(
  transferTeamLeaderEndpoint,
  createTransferTeamLeaderHandler(defaultTeamsDeps),
);
