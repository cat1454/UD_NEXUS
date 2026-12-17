import { getPrisma } from "@/lib/db";
import { feedRoutes } from "@/lib/feed/handlers";
export const { comments: GET, reply: POST } = feedRoutes(getPrisma);
