import { apiRoute } from "@/lib/api/route";
import { defaultAuthDeps } from "@/lib/auth/deps";
import { getSessionEndpoint } from "@/lib/auth/endpoints";
import { createGetSessionHandler } from "@/lib/auth/handlers";

// API-04 (T-015)
export const GET = apiRoute(getSessionEndpoint, createGetSessionHandler(defaultAuthDeps));
