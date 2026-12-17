import { CONNECTIONS_BRIDGE_CHANNEL } from "@ud-nexus/core";

import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";

import type { SavedConnectionDeps } from "./handlers";

export const defaultSavedConnectionDeps: SavedConnectionDeps = {
  prisma: getPrisma,
  redis: getRedis,
  now: () => new Date(),
  publish: async (message) => {
    await getRedis().publish(CONNECTIONS_BRIDGE_CHANNEL, message);
  },
};
