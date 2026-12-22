import type { Endpoint } from "@/lib/api/endpoint";

import {
  createJudgeAssignmentsEndpoint,
  replaceJudgeAssignmentEndpoint,
  unlockJudgeScoreEndpoint,
} from "./assignment-write-endpoints";
import { listRoundJudgeAssignmentsEndpoint } from "./assignments-endpoints";
import { getJudgeConflictsEndpoint, putJudgeConflictsEndpoint } from "./conflicts-endpoints";
import { reviewJudgeFacultyEndpoint } from "./faculty-review-endpoints";
import { listCompetitionJudgesEndpoint } from "./judges-endpoints";
import {
  changeCouncilEndpoint,
  listRoundRankingsEndpoint,
  previewRoundDraftResultsEndpoint,
  readCouncilEndpoint,
  saveRoundDraftResultsEndpoint,
} from "./results-endpoints";
import { revokeJudgeInvitationEndpoint } from "./revoke-endpoint";
import {
  getJudgeAssignmentEndpoint,
  listJudgeAssignmentsEndpoint,
  lockJudgeScoreEndpoint,
  saveJudgeScoreEndpoint,
} from "./score-endpoints";

export const judgingApiEndpoints: readonly Endpoint[] = [
  createJudgeAssignmentsEndpoint,
  replaceJudgeAssignmentEndpoint,
  unlockJudgeScoreEndpoint,
  listRoundJudgeAssignmentsEndpoint,
  getJudgeConflictsEndpoint,
  putJudgeConflictsEndpoint,
  reviewJudgeFacultyEndpoint,
  listCompetitionJudgesEndpoint,
  readCouncilEndpoint,
  changeCouncilEndpoint,
  listRoundRankingsEndpoint,
  saveRoundDraftResultsEndpoint,
  previewRoundDraftResultsEndpoint,
  revokeJudgeInvitationEndpoint,
  listJudgeAssignmentsEndpoint,
  getJudgeAssignmentEndpoint,
  saveJudgeScoreEndpoint,
  lockJudgeScoreEndpoint,
];
