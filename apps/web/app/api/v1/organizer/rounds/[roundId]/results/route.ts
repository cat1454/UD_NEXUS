import { apiRoute } from "@/lib/api/route";
import { saveRoundDraftResultsEndpoint } from "@/lib/judging/results-endpoints";
import {
  createSaveRoundDraftResultsHandler,
  roundResultsDeps,
} from "@/lib/judging/results-handlers";

export const PUT = apiRoute(
  saveRoundDraftResultsEndpoint,
  createSaveRoundDraftResultsHandler(roundResultsDeps),
);
