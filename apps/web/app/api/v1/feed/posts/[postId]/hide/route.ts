import { getPrisma } from "@/lib/db";
import { feedRoutes } from "@/lib/feed/handlers";
export const { hide: PUT, unhide: DELETE } = feedRoutes(getPrisma);
