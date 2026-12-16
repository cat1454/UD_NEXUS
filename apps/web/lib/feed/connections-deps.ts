import {
  CONNECTIONS_BRIDGE_CHANNEL,
  connectionsBridgeMessage,
  type MessageIdempotency,
} from "@ud-nexus/core";

import { getRedis } from "@/lib/redis";

import type { ConnectionDeps } from "./connections-handlers";

export function createRedisMessageIdempotency(): MessageIdempotency {
  return {
    get: (key) => getRedis().get(key),
    set: async (key, messageId, ttlSeconds) => {
      await getRedis().set(key, messageId, "EX", ttlSeconds);
    },
    claimSendSlot: async (key, windowMs) =>
      (await getRedis().set(key, "1", "PX", windowMs, "NX")) === "OK",
  };
}

// Redis được tạo khi có request đầu tiên để `next build` không đòi REDIS_URL.
export const defaultConnectionDeps: ConnectionDeps = {
  publish: async (message) => {
    await getRedis().publish(CONNECTIONS_BRIDGE_CHANNEL, connectionsBridgeMessage(message));
  },
  idempotency: createRedisMessageIdempotency,
  logger: console,
};
