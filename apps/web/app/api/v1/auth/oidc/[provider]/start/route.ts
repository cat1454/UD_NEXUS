import { apiRoute } from "@/lib/api/route";
import { defaultAuthDeps } from "@/lib/auth/deps";
import { oidcStartEndpoint } from "@/lib/auth/endpoints";
import { createOidcStartHandler } from "@/lib/auth/handlers";

// API-01 (T-013)
export const GET = apiRoute(oidcStartEndpoint, createOidcStartHandler(defaultAuthDeps));
