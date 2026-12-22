import type { Endpoint } from "@/lib/api/endpoint";

import {
  advisorDecisionEndpoint,
  createCompetitionDraftEndpoint,
  createResearchProjectEndpoint,
  listResearchAdvisorsEndpoint,
  listResearchUnitsEndpoint,
  submitResearchProjectEndpoint,
  updateResearchProjectEndpoint,
} from "./endpoints";
import { researchInvitationEndpoints } from "./invitations-endpoints";

export const researchApiEndpoints: readonly Endpoint[] = [
  createResearchProjectEndpoint,
  updateResearchProjectEndpoint,
  submitResearchProjectEndpoint,
  advisorDecisionEndpoint,
  createCompetitionDraftEndpoint,
  listResearchUnitsEndpoint,
  listResearchAdvisorsEndpoint,
  ...researchInvitationEndpoints,
];
