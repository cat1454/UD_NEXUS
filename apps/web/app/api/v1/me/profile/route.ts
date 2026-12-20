import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { updateMyProfileEndpoint } from "@/lib/me/profile-endpoints";
import { createUpdateMyProfileHandler } from "@/lib/me/profile-handlers";

// API-07 (T-050)
export const PATCH = apiRoute(updateMyProfileEndpoint, createUpdateMyProfileHandler(defaultMeDeps));
