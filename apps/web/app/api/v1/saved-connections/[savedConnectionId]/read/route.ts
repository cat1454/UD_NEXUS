import { apiRoute } from "@/lib/api/route";
import { defaultSavedConnectionDeps } from "@/lib/saved-connections/deps";
import { markSavedConnectionReadEndpoint } from "@/lib/saved-connections/endpoints";
import { createMarkSavedConnectionReadHandler } from "@/lib/saved-connections/handlers";

// API-176 (T-367)
export const PUT = apiRoute(
  markSavedConnectionReadEndpoint,
  createMarkSavedConnectionReadHandler(defaultSavedConnectionDeps),
);
