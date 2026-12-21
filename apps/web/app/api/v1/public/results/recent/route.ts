import { apiRoute } from "@/lib/api/route";
import { defaultPublicLandingDeps } from "@/lib/public-landing/deps";
import { recentPublicResultsEndpoint } from "@/lib/public-landing/endpoints";
import { createRecentPublicResultsHandler } from "@/lib/public-landing/handlers";

// API-177 (#359)
export const GET = apiRoute(
  recentPublicResultsEndpoint,
  createRecentPublicResultsHandler(defaultPublicLandingDeps),
);
