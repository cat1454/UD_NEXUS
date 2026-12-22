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
import { teamApplicationEndpoints } from "./application-endpoints";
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
  ...teamApplicationEndpoints,
  ...teamRecruitmentEndpoints,
];
