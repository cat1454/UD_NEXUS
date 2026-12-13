import { apiRoute } from "@/lib/api/route";
import { healthLiveEndpoint } from "@/lib/health/endpoints";
import { createHealthLiveHandler } from "@/lib/health/handlers";

// API-130 (T-047)
export const GET = apiRoute(healthLiveEndpoint, createHealthLiveHandler());
