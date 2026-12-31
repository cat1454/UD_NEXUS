import type { Endpoint } from "@/lib/api/endpoint";

import { getPublicResultsEndpoint, publishRoundResultsEndpoint } from "./endpoints";
import {
  createExtraAwardEndpoint,
  deleteExtraAwardEndpoint,
  listExtraAwardsEndpoint,
} from "./extra-award-endpoints";
import {
  deleteResultPhotoEndpoint,
  getResultPhotoEndpoint,
  listResultPhotosEndpoint,
  uploadResultPhotoEndpoint,
} from "./photo-endpoints";
import {
  getTeamCertificateEndpoint,
  getTeamResultsEndpoint,
  setTeamPostChoiceEndpoint,
} from "./team-results-endpoints";

export const resultsApiEndpoints: readonly Endpoint[] = [
  publishRoundResultsEndpoint,
  getPublicResultsEndpoint,
  getTeamResultsEndpoint,
  setTeamPostChoiceEndpoint,
  getTeamCertificateEndpoint,
  listResultPhotosEndpoint,
  uploadResultPhotoEndpoint,
  deleteResultPhotoEndpoint,
  getResultPhotoEndpoint,
  listExtraAwardsEndpoint,
  createExtraAwardEndpoint,
  deleteExtraAwardEndpoint,
];
