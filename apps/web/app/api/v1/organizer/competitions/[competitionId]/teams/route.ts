import { getPrisma } from "@/lib/db";
import { organizerTeamsRoutes } from "@/lib/organizer/teams";
import { getRedis } from "@/lib/redis";

export const GET = organizerTeamsRoutes({
  prisma: getPrisma,
  redis: getRedis,
  now: () => new Date(),
}).list;
