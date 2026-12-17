import { getPrisma } from "@/lib/db";
import { feedRoutes } from "@/lib/feed/handlers";
export const { detail: GET, remove: DELETE } = feedRoutes(getPrisma);
