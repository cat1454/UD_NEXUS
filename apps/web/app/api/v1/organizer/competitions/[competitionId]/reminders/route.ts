import { getPrisma } from "@/lib/db";
import { organizerTeamsRoutes } from "@/lib/organizer/teams";
import { getRedis } from "@/lib/redis";

export const POST = organizerTeamsRoutes({
  prisma: getPrisma,
  redis: getRedis,
  now: () => new Date(),
}).remind;
