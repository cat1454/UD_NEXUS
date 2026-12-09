import { apiRoute } from "@/lib/api/route";
import { defaultUniversityDeps } from "@/lib/universities/deps";
import { listUniversitiesEndpoint } from "@/lib/universities/endpoints";
import { createListUniversitiesHandler } from "@/lib/universities/handlers";

// API-15 (T-027)
export const GET = apiRoute(
  listUniversitiesEndpoint,
  createListUniversitiesHandler(defaultUniversityDeps),
);
