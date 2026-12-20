import { apiRoute } from "@/lib/api/route";
import { previewRoundDraftResultsEndpoint } from "@/lib/judging/results-endpoints";
import {
  createPreviewRoundDraftResultsHandler,
  roundResultsDeps,
} from "@/lib/judging/results-handlers";

export const GET = apiRoute(
  previewRoundDraftResultsEndpoint,
  createPreviewRoundDraftResultsHandler(roundResultsDeps),
);
