import { getPrisma } from "@/lib/db";
import { connectionRoutes } from "@/lib/feed/connections-handlers";
export const { leave: POST } = connectionRoutes(getPrisma);
