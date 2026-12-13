import { apiRoute } from "@/lib/api/route";
import { defaultDropSessionListDeps } from "@/lib/drop-sessions/deps";
import { listDropSessionsEndpoint } from "@/lib/drop-sessions/endpoints";
import { createListDropSessionsHandler } from "@/lib/drop-sessions/handlers";

// API-45 (T-018)
export const GET = apiRoute(
  listDropSessionsEndpoint,
  createListDropSessionsHandler(defaultDropSessionListDeps),
);
