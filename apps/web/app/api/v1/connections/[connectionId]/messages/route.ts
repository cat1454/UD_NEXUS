import { getPrisma } from "@/lib/db";
import { connectionRoutes } from "@/lib/feed/connections-handlers";
export const { messages: GET, send: POST } = connectionRoutes(getPrisma);
