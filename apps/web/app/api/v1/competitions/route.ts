import { apiRoute } from "@/lib/api/route";
import { defaultCompetitionPortalDeps } from "@/lib/competitions/deps";
import { listCompetitionsEndpoint } from "@/lib/competitions/endpoints";
import { createListCompetitionsHandler } from "@/lib/competitions/handlers";

// API-16 (T-018)
export const GET = apiRoute(
  listCompetitionsEndpoint,
  createListCompetitionsHandler(defaultCompetitionPortalDeps),
);
