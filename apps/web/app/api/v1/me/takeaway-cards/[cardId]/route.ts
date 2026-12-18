import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { updateTakeawayCardVisibilityEndpoint } from "@/lib/me/profile-endpoints";
import { createUpdateTakeawayCardVisibilityHandler } from "@/lib/me/profile-handlers";

// API-12 (T-050)
export const PATCH = apiRoute(
  updateTakeawayCardVisibilityEndpoint,
  createUpdateTakeawayCardVisibilityHandler(defaultMeDeps),
);
