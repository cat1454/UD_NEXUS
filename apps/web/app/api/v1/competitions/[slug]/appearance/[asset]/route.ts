import { apiRoute } from "@/lib/api/route";
import { defaultCompetitionPortalDeps } from "@/lib/competitions/deps";
import { getCompetitionAppearanceAssetEndpoint } from "@/lib/competitions/endpoints";
import { createGetCompetitionAppearanceAssetHandler } from "@/lib/competitions/handlers";

export const runtime = "nodejs";

export const GET = apiRoute(
  getCompetitionAppearanceAssetEndpoint,
  createGetCompetitionAppearanceAssetHandler(defaultCompetitionPortalDeps),
);
