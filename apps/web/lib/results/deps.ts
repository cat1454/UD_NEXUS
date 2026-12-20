import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";

import type { PublishResultsDeps } from "./publish-handler";

export const defaultPublishResultsDeps: PublishResultsDeps = {
  prisma: getPrisma,
  redis: getRedis,
  now: () => new Date(),
};
