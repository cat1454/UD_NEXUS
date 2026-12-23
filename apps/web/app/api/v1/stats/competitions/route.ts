import { apiRoute } from "@/lib/api/route";
import { competitionStatisticsEndpoint } from "@/lib/statistics/endpoints";
import { createCompetitionStatisticsHandler } from "@/lib/statistics/handlers";

export const GET = apiRoute(competitionStatisticsEndpoint, createCompetitionStatisticsHandler());
