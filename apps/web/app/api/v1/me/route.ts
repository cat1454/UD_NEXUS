import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { getMyProfileEndpoint } from "@/lib/me/profile-endpoints";
import { createGetMyProfileHandler } from "@/lib/me/profile-handlers";

// API-06 (T-050)
export const GET = apiRoute(getMyProfileEndpoint, createGetMyProfileHandler(defaultMeDeps));
