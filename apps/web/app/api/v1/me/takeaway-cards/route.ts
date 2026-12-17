import { apiRoute } from "@/lib/api/route";
import { defaultSavedConnectionDeps } from "@/lib/saved-connections/deps";
import { listTakeawayCardsEndpoint } from "@/lib/saved-connections/endpoints";
import { createListTakeawayCardsHandler } from "@/lib/saved-connections/handlers";

// API-11 (T-100)
export const GET = apiRoute(
  listTakeawayCardsEndpoint,
  createListTakeawayCardsHandler(defaultSavedConnectionDeps),
);
