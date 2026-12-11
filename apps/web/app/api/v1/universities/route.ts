import { apiRoute } from "@/lib/api/route";
import { defaultMeDeps } from "@/lib/me/deps";
import { listUniversitiesEndpoint } from "@/lib/me/endpoints";
import { createListUniversitiesHandler } from "@/lib/me/handlers";

// API-15 (T-020)
export const GET = apiRoute(listUniversitiesEndpoint, createListUniversitiesHandler(defaultMeDeps));
