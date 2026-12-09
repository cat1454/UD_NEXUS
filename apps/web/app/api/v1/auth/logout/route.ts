import { apiRoute } from "@/lib/api/route";
import { defaultAuthDeps } from "@/lib/auth/deps";
import { logoutEndpoint } from "@/lib/auth/endpoints";
import { createLogoutHandler } from "@/lib/auth/handlers";

// API-05 (T-015)
export const POST = apiRoute(logoutEndpoint, createLogoutHandler(defaultAuthDeps));
