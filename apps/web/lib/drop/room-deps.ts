import { getPrisma } from "@/lib/db";
import { getRedis } from "@/lib/redis";

import { readOnlineParticipants } from "./room-presence";
import type { DropRoomDeps } from "./room-handlers";

export const defaultDropRoomDeps: DropRoomDeps = {
  prisma: getPrisma,
  onlineParticipants: (participantIds) => readOnlineParticipants(getRedis, participantIds),
  now: () => new Date(),
};
