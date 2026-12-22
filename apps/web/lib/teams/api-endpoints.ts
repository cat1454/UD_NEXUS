import type { Endpoint } from "@/lib/api/endpoint";

import {
  createTeamEndpoint,
  getTeamSpaceEndpoint,
  joinTeamByCodeEndpoint,
  joinTeamByLinkEndpoint,
  regenerateTeamInviteCodeEndpoint,
  removeTeamMemberEndpoint,
  transferTeamLeaderEndpoint,
} from "./endpoints";

export const teamsApiEndpoints: readonly Endpoint[] = [
  createTeamEndpoint,
  getTeamSpaceEndpoint,
  regenerateTeamInviteCodeEndpoint,
  joinTeamByCodeEndpoint,
  joinTeamByLinkEndpoint,
  removeTeamMemberEndpoint,
  transferTeamLeaderEndpoint,
];
