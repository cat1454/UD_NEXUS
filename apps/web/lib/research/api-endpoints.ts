import type { Endpoint } from "@/lib/api/endpoint";

import {
  advisorDecisionEndpoint,
  createCompetitionDraftEndpoint,
  createResearchProjectEndpoint,
  createTeamResearchDraftEndpoint,
  listResearchAdvisorsEndpoint,
  listResearchUnitsEndpoint,
  recordResearchAcceptanceEndpoint,
  submitResearchProjectEndpoint,
  submitResearchReportEndpoint,
  unitDecisionEndpoint,
  updateResearchProjectEndpoint,
} from "./endpoints";
import { researchInvitationEndpoints } from "./invitations-endpoints";
import { researchReadEndpoints } from "./read-endpoints";
import { researchTopicEndpoints } from "./topics-endpoints";

export const researchApiEndpoints: readonly Endpoint[] = [
  createResearchProjectEndpoint,
  updateResearchProjectEndpoint,
  submitResearchProjectEndpoint,
  advisorDecisionEndpoint,
  unitDecisionEndpoint,
  submitResearchReportEndpoint,
  recordResearchAcceptanceEndpoint,
  createCompetitionDraftEndpoint,
  createTeamResearchDraftEndpoint,
  listResearchUnitsEndpoint,
  listResearchAdvisorsEndpoint,
  ...researchInvitationEndpoints,
  ...researchReadEndpoints,
  ...researchTopicEndpoints,
];
