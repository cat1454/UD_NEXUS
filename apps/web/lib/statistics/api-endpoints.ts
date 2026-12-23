import type { Endpoint } from "@/lib/api/endpoint";

import { competitionStatisticsEndpoint, exportCompetitionStatisticsEndpoint } from "./endpoints";

export const statisticsApiEndpoints: readonly Endpoint[] = [
  competitionStatisticsEndpoint,
  exportCompetitionStatisticsEndpoint,
];
