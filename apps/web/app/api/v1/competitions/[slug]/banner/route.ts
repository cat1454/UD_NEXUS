import { apiRoute } from "@/lib/api/route";
import { defaultCompetitionPortalDeps } from "@/lib/competitions/deps";
import { getCompetitionBannerEndpoint } from "@/lib/competitions/endpoints";
import { createGetCompetitionBannerHandler } from "@/lib/competitions/handlers";

export const runtime = "nodejs";

export const GET = apiRoute(
  getCompetitionBannerEndpoint,
  createGetCompetitionBannerHandler(defaultCompetitionPortalDeps),
);
