import { apiRoute } from "@/lib/api/route";
import { defaultCompetitionPortalDeps } from "@/lib/competitions/deps";
import { getCompetitionRulesFileEndpoint } from "@/lib/competitions/endpoints";
import { createGetCompetitionRulesFileHandler } from "@/lib/competitions/handlers";

// API-18 (T-019)
export const GET = apiRoute(
  getCompetitionRulesFileEndpoint,
  createGetCompetitionRulesFileHandler(defaultCompetitionPortalDeps),
);
