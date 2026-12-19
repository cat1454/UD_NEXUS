import { apiRoute } from "@/lib/api/route";
import { listRoundRankingsEndpoint } from "@/lib/judging/results-endpoints";
import { createListRoundRankingsHandler, roundResultsDeps } from "@/lib/judging/results-handlers";

export const GET = apiRoute(
  listRoundRankingsEndpoint,
  createListRoundRankingsHandler(roundResultsDeps),
);
