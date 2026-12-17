import { getPrisma } from "@/lib/db";
import { feedRoutes } from "@/lib/feed/handlers";
export const { list: GET, create: POST } = feedRoutes(getPrisma);
