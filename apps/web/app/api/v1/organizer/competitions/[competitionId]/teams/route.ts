import { getPrisma } from "@/lib/db";
import { organizerTeamsRoutes } from "@/lib/organizer/teams";
import { redisIdempotencyStore } from "@/lib/api/idempotency";
import { getRedis } from "@/lib/redis";

export const GET = organizerTeamsRoutes({
  prisma: getPrisma,
  idempotency: () => redisIdempotencyStore(getRedis()),
  now: () => new Date(),
}).list;
