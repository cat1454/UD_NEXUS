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
    claimId: async (key, proposedId, ttlSeconds) => {
      const redis = getRedis();
      const claimed = await redis.set(key, proposedId, "EX", ttlSeconds, "NX");
      if (claimed === "OK") return proposedId;
      return (await redis.get(key)) ?? proposedId;
    },
    claimSendSlot: async (key, windowMs, token) => {
      const redis = getRedis();
      const claimed = await redis.set(key, token ?? "1", "PX", windowMs, "NX");
      if (claimed === "OK") return true;
      return token !== undefined && (await redis.get(key)) === token;
    },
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
