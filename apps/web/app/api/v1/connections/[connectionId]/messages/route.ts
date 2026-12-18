import { getPrisma } from "@/lib/db";
import { defaultConnectionDeps } from "@/lib/feed/connections-deps";
import { connectionRoutes } from "@/lib/feed/connections-handlers";
export const { messages: GET, send: POST } = connectionRoutes(getPrisma, defaultConnectionDeps);
