import type { Endpoint } from "@/lib/api/endpoint";

import { getPublicResultsEndpoint, publishRoundResultsEndpoint } from "./endpoints";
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
];
