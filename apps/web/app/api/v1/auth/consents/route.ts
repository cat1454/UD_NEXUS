import { apiRoute } from "@/lib/api/route";
import { defaultAuthDeps } from "@/lib/auth/deps";
import { createConsentsEndpoint } from "@/lib/auth/endpoints";
import { createConsentsHandler } from "@/lib/auth/handlers";

// API-03 (T-013)
export const POST = apiRoute(createConsentsEndpoint, createConsentsHandler(defaultAuthDeps));
