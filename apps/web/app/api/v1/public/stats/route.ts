import { apiRoute } from "@/lib/api/route";
import { defaultPublicLandingDeps } from "@/lib/public-landing/deps";
import { publicStatsEndpoint } from "@/lib/public-landing/endpoints";
import { createPublicStatsHandler } from "@/lib/public-landing/handlers";

// API-178 (#359)
export const GET = apiRoute(
  publicStatsEndpoint,
  createPublicStatsHandler(defaultPublicLandingDeps),
);
