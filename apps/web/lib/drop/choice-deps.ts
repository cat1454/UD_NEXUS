import { DROP_ROOM_OUTCOME_CHANNEL, dropRoomOutcomeMessage } from "@ud-nexus/core";

import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";

import type { DropChoiceDeps } from "./choice-handlers";

export const defaultDropChoiceDeps: DropChoiceDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  publishOutcome: async (roomId) => {
    await getRedis().publish(DROP_ROOM_OUTCOME_CHANNEL, dropRoomOutcomeMessage(roomId));
  },
};
