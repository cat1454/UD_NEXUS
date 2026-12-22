import type { Endpoint } from "@/lib/api/endpoint";

import {
  createTeamEndpoint,
  createTeamFromContactEndpoint,
  getTeamSpaceEndpoint,
  joinTeamByCodeEndpoint,
  joinTeamByLinkEndpoint,
  regenerateTeamInviteCodeEndpoint,
  removeTeamMemberEndpoint,
  transferTeamLeaderEndpoint,
} from "./endpoints";
import { teamRecruitmentEndpoints } from "./recruitment-endpoints";

export const teamsApiEndpoints: readonly Endpoint[] = [
  createTeamEndpoint,
  createTeamFromContactEndpoint,
  getTeamSpaceEndpoint,
  regenerateTeamInviteCodeEndpoint,
  joinTeamByCodeEndpoint,
  joinTeamByLinkEndpoint,
  removeTeamMemberEndpoint,
  transferTeamLeaderEndpoint,
  ...teamRecruitmentEndpoints,
];
