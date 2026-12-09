import { apiRoute } from "@/lib/api/route";
import { defaultAuthDeps } from "@/lib/auth/deps";
import { oidcCallbackEndpoint } from "@/lib/auth/endpoints";
import { createOidcCallbackHandler } from "@/lib/auth/handlers";

// API-02 (T-013)
export const GET = apiRoute(oidcCallbackEndpoint, createOidcCallbackHandler(defaultAuthDeps));
