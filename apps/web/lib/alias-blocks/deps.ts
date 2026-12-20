import { CONNECTIONS_BRIDGE_CHANNEL } from "@ud-nexus/core";

import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";

import type { AliasBlockDeps } from "./handlers";

export const aliasBlockDeps: AliasBlockDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  publish: (message) =>
    getRedis()
      .publish(CONNECTIONS_BRIDGE_CHANNEL, message)
      .then(() => undefined),
};
