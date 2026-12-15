import { apiRoute } from "@/lib/api/route";
import { defaultDropDeps } from "@/lib/drop/deps";
import { listDropSessionsEndpoint } from "@/lib/drop/endpoints";
import { createListDropSessionsHandler } from "@/lib/drop/handlers";

// API-45 (T-067)
export const GET = apiRoute(
  listDropSessionsEndpoint,
  createListDropSessionsHandler(defaultDropDeps),
);
