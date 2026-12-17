import { apiRoute } from "@/lib/api/route";
import { defaultDropChoiceDeps } from "@/lib/drop/choice-deps";
import { getDropRoomOutcomeEndpoint } from "@/lib/drop/choice-endpoints";
import { createGetDropRoomOutcomeHandler } from "@/lib/drop/choice-handlers";

// API-52 (T-098)
export const GET = apiRoute(
  getDropRoomOutcomeEndpoint,
  createGetDropRoomOutcomeHandler(defaultDropChoiceDeps),
);
