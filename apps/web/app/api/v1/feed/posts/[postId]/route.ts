import { getPrisma } from "@/lib/db";
import { defaultConnectionDeps } from "@/lib/feed/connections-deps";
import { feedConnectionHooks } from "@/lib/feed/connections-handlers";
import { feedRoutes } from "@/lib/feed/handlers";
export const { detail: GET, remove: DELETE } = feedRoutes(
  getPrisma,
  undefined,
  feedConnectionHooks(defaultConnectionDeps),
);
