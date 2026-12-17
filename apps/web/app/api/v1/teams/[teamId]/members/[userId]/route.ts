import { apiRoute } from "@/lib/api/route";
import { defaultTeamsDeps } from "@/lib/teams/deps";
import { removeTeamMemberEndpoint } from "@/lib/teams/endpoints";
import { createRemoveTeamMemberHandler } from "@/lib/teams/membership-handlers";

export const DELETE = apiRoute(
  removeTeamMemberEndpoint,
  createRemoveTeamMemberHandler(defaultTeamsDeps),
);
