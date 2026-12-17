import { getPrisma } from "@/lib/db";
import { feedRoutes } from "@/lib/feed/handlers";
export const { rate: PUT, unrate: DELETE } = feedRoutes(getPrisma);
