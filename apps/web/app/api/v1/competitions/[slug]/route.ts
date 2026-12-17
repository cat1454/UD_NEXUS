import { apiRoute } from "@/lib/api/route";
import { defaultCompetitionPortalDeps } from "@/lib/competitions/deps";
import { getCompetitionDetailEndpoint } from "@/lib/competitions/endpoints";
import { createGetCompetitionDetailHandler } from "@/lib/competitions/handlers";

// API-17 (T-019)
export const GET = apiRoute(
  getCompetitionDetailEndpoint,
  createGetCompetitionDetailHandler(defaultCompetitionPortalDeps),
);
