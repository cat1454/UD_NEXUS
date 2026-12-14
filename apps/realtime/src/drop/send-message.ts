// WS-04 send_message (N03, QT1, QT5, QT11, QT12, T-070): kiểm tư cách, giai đoạn phòng, người gửi và
// nội dung rồi mới lưu. Không biết gì về socket, nơi gọi lo phát message_created.
import {
  ApiError,
  DROP_MESSAGE_IDEMPOTENCY_TTL_SECONDS,
  RATE_LIMIT_RULES,
  checkDropMessageContent,
  dropMessageIdempotencyKey,
  dropMessagePurgeAfter,
  dropRoomClock,
  isAnonRestricted,
  rateLimitKey,
  toDropMessagePayload,
  type DropMessagePayload,
  type DropSendMessageInput,
} from "@ud-nexus/core";
import type { Redis } from "ioredis";

import type { DropStore } from "./store";
import { uuidV7 } from "./uuid-v7";

const MS_PER_SECOND = 1000;

export interface SendMessageDeps {
  readonly store: DropStore;
  readonly redis: Redis;
  readonly now: () => Date;
  readonly logger: { readonly error: (message: string, error?: unknown) => void };
}

export interface SentMessage {
  readonly messageId: string;
  /** `null` khi là lần gửi lại của tin đã lưu: không phát cho phòng lần nữa. */
  readonly payload: DropMessagePayload | null;
}

async function assertSenderAllowed(deps: SendMessageDeps, userId: string, at: Date) {
  const sender = await deps.store.findSender(userId);
  if (sender === null) throw new ApiError("UNAUTHENTICATED");
  if (isAnonRestricted(sender, at)) throw new ApiError("ANON_RESTRICTED");
  if (!sender.hasChatConsent) {
    throw new ApiError("CONSENT_REQUIRED", {
      message: "Cần đồng ý lưu lịch sử thảo luận (CHAT_HISTORY) trước khi gửi tin.",
      hint: "Mở màn hình chấp thuận và xác nhận mục đích CHAT_HISTORY.",
    });
  }
}

/** Ngưỡng 1 tin/giây nên chỉ cần một khóa có hạn: lần bị chặn không kéo dài cửa sổ. */
async function assertWithinRateLimit(redis: Redis, userId: string) {
  const rule = RATE_LIMIT_RULES.dropMessage;
  const key = rateLimitKey(rule, `user:${userId}`);
  const claimed = await redis.set(key, "1", "PX", rule.windowSeconds * MS_PER_SECOND, "NX");
  if (claimed === null) {
    throw new ApiError("RATE_LIMITED", { details: { retryAfterSeconds: rule.windowSeconds } });
  }
}

/**
 * Cấp messageId cho clientMsgId trước khi lưu và giữ suốt thời hạn chống trùng. Gửi lại dùng đúng id đó,
 * nên khóa chính chặn bản trùng kể cả khi Redis hoặc tiến trình lỗi giữa chừng: không cần ghi Redis
 * thêm lần nào sau khi tin đã lưu.
 */
async function reserveMessageId(redis: Redis, key: string, at: Date): Promise<string> {
  const candidate = uuidV7(at);
  const reserved = await redis.set(
    key,
    candidate,
    "EX",
    DROP_MESSAGE_IDEMPOTENCY_TTL_SECONDS,
    "NX",
    "GET",
  );
  return reserved ?? candidate;
}

export async function sendDropMessage(
  deps: SendMessageDeps,
  userId: string,
  input: DropSendMessageInput,
): Promise<SentMessage> {
  const membership = await deps.store.findMembership(input.roomId, userId);
  if (membership === null) throw new ApiError("NOT_FOUND");

  const key = dropMessageIdempotencyKey(userId, input.roomId, input.clientMsgId);
  // Trước kiểm giai đoạn: client gửi lại tin đã lưu sau khi hết giờ vẫn nhận được messageId.
  const reserved = await deps.redis.get(key);
  if (reserved !== null && (await deps.store.hasMessage(reserved))) {
    return { messageId: reserved, payload: null };
  }

  // Một mốc giờ cho cả kiểm tra lẫn created_at, nên không có tin nào lưu sau giờ thảo luận.
  const at = deps.now();
  if (dropRoomClock(membership.room, at).status !== "DISCUSSING") {
    throw new ApiError("CONFLICT", {
      message: "Phòng không còn trong thời gian thảo luận.",
      hint: "Chỉ gửi tin được trong 8 phút thảo luận của phòng.",
    });
  }
  await assertSenderAllowed(deps, userId, at);
  const violation = checkDropMessageContent(input.text);
  if (violation !== null) {
    throw new ApiError("CONTENT_FILTERED", { details: { ...violation } });
  }
  await assertWithinRateLimit(deps.redis, userId);

  const messageId = await reserveMessageId(deps.redis, key, at);
  const isNew = await deps.store.createMessage({
    id: messageId,
    roomId: input.roomId,
    participantId: membership.participantId,
    body: input.text,
    createdAt: at,
    purgeAfter: dropMessagePurgeAfter(at),
  });
  if (!isNew) return { messageId, payload: null };
  return {
    messageId,
    payload: toDropMessagePayload({
      id: messageId,
      kind: "USER",
      body: input.text,
      createdAt: at,
      alias: membership.alias,
    }),
  };
}
