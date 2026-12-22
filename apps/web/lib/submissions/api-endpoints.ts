import type { Endpoint } from "@/lib/api/endpoint";

import { listMySubmissionDeadlinesEndpoint } from "./deadline-endpoints";
import {
  acquireSubmissionFieldLockEndpoint,
  fixSubmissionLinkEndpoint,
  initRoundSubmissionEndpoint,
  listSubmissionVersionsEndpoint,
  openRoundSubmissionEndpoint,
  preflightSubmissionEndpoint,
  releaseSubmissionFieldLockEndpoint,
  restoreSubmissionVersionEndpoint,
  saveSubmissionDraftEndpoint,
  submitSubmissionEndpoint,
} from "./endpoints";
import {
  deleteSubmissionFileEndpoint,
  downloadSubmissionFileEndpoint,
  uploadSubmissionFileEndpoint,
} from "./file-endpoints";

export const submissionsApiEndpoints: readonly Endpoint[] = [
  listMySubmissionDeadlinesEndpoint,
  openRoundSubmissionEndpoint,
  initRoundSubmissionEndpoint,
  saveSubmissionDraftEndpoint,
  acquireSubmissionFieldLockEndpoint,
  releaseSubmissionFieldLockEndpoint,
  listSubmissionVersionsEndpoint,
  restoreSubmissionVersionEndpoint,
  preflightSubmissionEndpoint,
  submitSubmissionEndpoint,
  fixSubmissionLinkEndpoint,
  uploadSubmissionFileEndpoint,
  downloadSubmissionFileEndpoint,
  deleteSubmissionFileEndpoint,
];
