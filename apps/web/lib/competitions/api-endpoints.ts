import type { Endpoint } from "@/lib/api/endpoint";

import {
  getCompetitionBannerEndpoint,
  getCompetitionDetailEndpoint,
  getCompetitionRulesFileEndpoint,
  listCompetitionsEndpoint,
} from "./endpoints";

export const competitionsApiEndpoints: readonly Endpoint[] = [
  listCompetitionsEndpoint,
  getCompetitionDetailEndpoint,
  getCompetitionRulesFileEndpoint,
  getCompetitionBannerEndpoint,
];
