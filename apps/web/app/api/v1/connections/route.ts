import { getPrisma } from "@/lib/db";
import { connectionRoutes } from "@/lib/feed/connections-handlers";
export const { list: GET, request: POST } = connectionRoutes(getPrisma);
