import { getPrisma } from "@/lib/db";
import { defaultConnectionDeps } from "@/lib/feed/connections-deps";
import { connectionRoutes } from "@/lib/feed/connections-handlers";
export const { list: GET, request: POST } = connectionRoutes(getPrisma, defaultConnectionDeps);
