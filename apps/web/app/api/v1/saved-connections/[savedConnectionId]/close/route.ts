import { apiRoute } from "@/lib/api/route";
import { defaultSavedConnectionDeps } from "@/lib/saved-connections/deps";
import { closeSavedConnectionEndpoint } from "@/lib/saved-connections/endpoints";
import { createCloseSavedConnectionHandler } from "@/lib/saved-connections/handlers";

// API-55 (T-100)
export const POST = apiRoute(
  closeSavedConnectionEndpoint,
  createCloseSavedConnectionHandler(defaultSavedConnectionDeps),
);
