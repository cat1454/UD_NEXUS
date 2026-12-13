import { apiRoute } from "@/lib/api/route";
import { healthReadyEndpoint } from "@/lib/health/endpoints";
import { createHealthReadyHandler, defaultHealthDeps } from "@/lib/health/handlers";

// API-131 (T-047)
export const GET = apiRoute(healthReadyEndpoint, createHealthReadyHandler(defaultHealthDeps));
