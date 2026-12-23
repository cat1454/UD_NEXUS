import { apiRoute } from "@/lib/api/route";
import { exportCompetitionStatisticsEndpoint } from "@/lib/statistics/endpoints";
import { createExportCompetitionStatisticsHandler } from "@/lib/statistics/handlers";

export const GET = apiRoute(
  exportCompetitionStatisticsEndpoint,
  createExportCompetitionStatisticsHandler(),
);
