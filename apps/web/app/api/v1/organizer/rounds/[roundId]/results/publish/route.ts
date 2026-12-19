import { apiRoute } from "@/lib/api/route";
import { defaultPublishResultsDeps } from "@/lib/results/deps";
import { publishRoundResultsEndpoint } from "@/lib/results/endpoints";
import { createPublishResultsHandler } from "@/lib/results/publish-handler";

// API-104 (T-065)
export const POST = apiRoute(
  publishRoundResultsEndpoint,
  createPublishResultsHandler(defaultPublishResultsDeps),
);
