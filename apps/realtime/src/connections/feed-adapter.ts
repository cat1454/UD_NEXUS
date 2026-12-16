// Adapter kênh FEED (Bảng tin, 72 giờ) cho namespace /connections (WS-13, WS-14, WS-16, T-104). Chính
// sách 72 giờ, cửa sổ chọn 24 giờ, chặn bí danh và quy tắc gửi tin nằm ở @ud-nexus/core (dùng chung với
// API-65 của Web); adapter chỉ nối với CSDL và Redis. Kênh SAVED 7 ngày sau Phiên ghép đội có adapter riêng.
import {
  ApiError,
  feedChannelJoinDecision,
  feedChannelStatusPayload,
  sendFeedChannelMessage,
  type MessageIdempotency,
} from "@ud-nexus/core";
import {
  createPrismaFeedChannelStore,
  findFeedChannelAccess,
  type PrismaClient,
} from "@ud-nexus/db";
import type { Redis } from "ioredis";

import type { ConnectionChannelAdapter } from "./adapter";

export function createRedisMessageIdempotency(redis: Redis): MessageIdempotency {
  return {
    get: (key) => redis.get(key),
    set: async (key, messageId, ttlSeconds) => {
      await redis.set(key, messageId, "EX", ttlSeconds);
    },
    claimSendSlot: async (key, windowMs) =>
      (await redis.set(key, "1", "PX", windowMs, "NX")) === "OK",
  };
}

export function createFeedChannelAdapter(
  prisma: PrismaClient,
  redis: Redis,
): ConnectionChannelAdapter {
  const store = createPrismaFeedChannelStore(prisma);
  const idempotency = createRedisMessageIdempotency(redis);
  return {
    channelType: "FEED",
    async authorizeJoin(channelId, userId, now) {
      const access = await findFeedChannelAccess(prisma, channelId, userId);
      if (access === null) return null;
      return feedChannelJoinDecision(
        access.channel,
        { isBlocked: access.isBlocked, isPostVisible: access.isPostVisible },
        now,
      );
    },
    async sendMessage({ channelId, userId, clientMsgId, text, now }) {
      const sent = await sendFeedChannelMessage(store, idempotency, {
        channelId,
        userId,
        clientMsgId,
        text,
        now,
      });
      return {
        messageId: sent.messageId,
        payload: sent.isReplay
          ? null
          : {
              channelType: "FEED",
              channelId,
              messageId: sent.messageId,
              alias: sent.alias,
              text: sent.text,
              createdAt: sent.createdAt.toISOString(),
            },
      };
    },
    async readStatus(channelId, userId, now) {
      const access = await findFeedChannelAccess(prisma, channelId, userId);
      if (access === null) throw new ApiError("NOT_FOUND");
      return feedChannelStatusPayload(access.channel, now);
    },
  };
}
