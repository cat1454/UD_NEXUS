// Cờ trực tuyến của người trong phòng trên Redis, để mọi tiến trình Realtime và API-50 cùng thấy
// (T-070). Khóa tự hết hạn nên tiến trình chết không để lại người "trực tuyến" mãi.
import {
  DROP_JOINED_TTL_SECONDS,
  DROP_PRESENCE_TTL_SECONDS,
  dropJoinedKey,
  dropPresenceKey,
} from "@ud-nexus/core";
import type { Redis } from "ioredis";

export function createDropPresence(redis: Redis) {
  return {
    /** Đánh dấu hoặc gia hạn cờ trực tuyến. */
    async touch(participantIds: readonly string[]): Promise<void> {
      if (participantIds.length === 0) return;
      const pipeline = redis.pipeline();
      for (const id of participantIds) {
        pipeline.set(dropPresenceKey(id), "1", "EX", DROP_PRESENCE_TTL_SECONDS);
        pipeline.set(dropJoinedKey(id), "1", "EX", DROP_JOINED_TTL_SECONDS);
      }
      await pipeline.exec();
    },

    async remove(participantId: string): Promise<void> {
      await redis.del(dropPresenceKey(participantId));
    },

    async online(participantIds: readonly string[]): Promise<ReadonlySet<string>> {
      if (participantIds.length === 0) return new Set();
      const values = await redis.mget(participantIds.map(dropPresenceKey));
      return new Set(participantIds.filter((_, index) => values[index] !== null));
    },

    /** Người đã từng vào phòng nhưng không còn cờ trực tuyến. */
    async lost(participantIds: readonly string[]): Promise<ReadonlySet<string>> {
      if (participantIds.length === 0) return new Set();
      const values = await redis.mget([
        ...participantIds.map(dropPresenceKey),
        ...participantIds.map(dropJoinedKey),
      ]);
      return new Set(
        participantIds.filter(
          (_, index) => values[index] === null && values[participantIds.length + index] !== null,
        ),
      );
    },
  };
}

export type DropPresence = ReturnType<typeof createDropPresence>;
