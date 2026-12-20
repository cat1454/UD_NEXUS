import { apiRoute } from "@/lib/api/route";
import { getPublicResultsEndpoint } from "@/lib/results/endpoints";
import { defaultPublicResultsDeps } from "@/lib/results/public-deps";
import { createPublicResultsHandler, noStoreOnError } from "@/lib/results/public-handler";

// API-19 (T-073)
export const GET = noStoreOnError(
  apiRoute(getPublicResultsEndpoint, createPublicResultsHandler(defaultPublicResultsDeps)),
);
