import type { Endpoint } from "@/lib/api/endpoint";

import {
  getCompetitionAppearanceAssetEndpoint,
  getCompetitionBannerEndpoint,
  getCompetitionDetailEndpoint,
  getCompetitionRulesFileEndpoint,
  listCompetitionsEndpoint,
} from "./endpoints";

export const competitionsApiEndpoints: readonly Endpoint[] = [
  listCompetitionsEndpoint,
  getCompetitionDetailEndpoint,
  getCompetitionRulesFileEndpoint,
  getCompetitionAppearanceAssetEndpoint,
  getCompetitionBannerEndpoint,
];
