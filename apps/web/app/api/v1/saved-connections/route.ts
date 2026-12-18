import { apiRoute } from "@/lib/api/route";
import { defaultSavedConnectionDeps } from "@/lib/saved-connections/deps";
import { listSavedConnectionsEndpoint } from "@/lib/saved-connections/endpoints";
import { createListSavedConnectionsHandler } from "@/lib/saved-connections/handlers";

// API-53 (T-100)
export const GET = apiRoute(
  listSavedConnectionsEndpoint,
  createListSavedConnectionsHandler(defaultSavedConnectionDeps),
);
