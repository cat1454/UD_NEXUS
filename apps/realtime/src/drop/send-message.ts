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

/** Giữ chỗ clientMsgId trong lúc đang lưu; tiến trình chết giữa chừng thì chỗ giữ tự hết. */
const PENDING_CLAIM_TTL_MS = 30_000;
const PENDING = "";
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

/** Kết quả của lần gửi trước cùng clientMsgId; `null` khi chưa gửi lần nào. */
async function previousResult(redis: Redis, key: string): Promise<SentMessage | null> {
  const stored = await redis.get(key);
  if (stored === null) return null;
  if (stored === PENDING) {
    throw new ApiError("CONFLICT", {
      message: "Tin nhắn này đang được gửi.",
      hint: "Chờ một lát rồi gửi lại cùng clientMsgId để nhận kết quả.",
    });
  }
  return { messageId: stored, payload: null };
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

export async function sendDropMessage(
  deps: SendMessageDeps,
  userId: string,
  input: DropSendMessageInput,
): Promise<SentMessage> {
  const membership = await deps.store.findMembership(input.roomId, userId);
  if (membership === null) throw new ApiError("NOT_FOUND");

  const key = dropMessageIdempotencyKey(userId, input.roomId, input.clientMsgId);
  // Trước kiểm giai đoạn: client gửi lại tin đã lưu sau khi hết giờ vẫn nhận được messageId.
  const previous = await previousResult(deps.redis, key);
  if (previous !== null) return previous;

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

  const claimed = await deps.redis.set(key, PENDING, "PX", PENDING_CLAIM_TTL_MS, "NX");
  if (claimed === null) {
    const racing = await previousResult(deps.redis, key);
    if (racing !== null) return racing;
    throw new ApiError("CONFLICT");
  }
  const messageId = await storeClaimed(deps, key, userId, {
    roomId: input.roomId,
    participantId: membership.participantId,
    body: input.text,
    createdAt: at,
    purgeAfter: dropMessagePurgeAfter(at),
  });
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

/** Lưu tin đã giữ chỗ; lỗi thì nhả chỗ để client gửi lại được. */
async function storeClaimed(
  deps: SendMessageDeps,
  key: string,
  userId: string,
  message: Parameters<DropStore["createMessage"]>[0],
): Promise<string> {
  let messageId: string;
  try {
    await assertWithinRateLimit(deps.redis, userId);
    ({ id: messageId } = await deps.store.createMessage(message));
  } catch (error) {
    await deps.redis.del(key);
    throw error;
  }
  // Tin đã lưu: Redis lỗi ở bước ghi nhớ thì vẫn báo thành công và phát cho phòng.
  await deps.redis
    .set(key, messageId, "EX", DROP_MESSAGE_IDEMPOTENCY_TTL_SECONDS)
    .catch((error: unknown) => {
      deps.logger.error("[realtime] Không ghi nhớ được clientMsgId trên Redis", error);
    });
  return messageId;
}
