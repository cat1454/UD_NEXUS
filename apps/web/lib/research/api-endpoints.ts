import type { Endpoint } from "@/lib/api/endpoint";

import {
  advisorDecisionEndpoint,
  createCompetitionDraftEndpoint,
  createResearchProjectEndpoint,
  createTeamResearchDraftEndpoint,
  listResearchAdvisorsEndpoint,
  listResearchUnitsEndpoint,
  submitResearchProjectEndpoint,
  unitDecisionEndpoint,
  updateResearchProjectEndpoint,
} from "./endpoints";
import { researchInvitationEndpoints } from "./invitations-endpoints";

export const researchApiEndpoints: readonly Endpoint[] = [
  createResearchProjectEndpoint,
  updateResearchProjectEndpoint,
  submitResearchProjectEndpoint,
  advisorDecisionEndpoint,
  unitDecisionEndpoint,
  createCompetitionDraftEndpoint,
  createTeamResearchDraftEndpoint,
  listResearchUnitsEndpoint,
  listResearchAdvisorsEndpoint,
  ...researchInvitationEndpoints,
];
