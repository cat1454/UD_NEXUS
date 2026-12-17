// WS-04 send_message (N03, QT1, QT5, QT11, QT12, T-070): kiểm tư cách, giai đoạn phòng, người gửi và
// nội dung rồi mới lưu. Không biết gì về socket, nơi gọi lo phát message_created.
import {
  ApiError,
  DROP_MESSAGE_IDEMPOTENCY_TTL_SECONDS,
  RATE_LIMIT_RULES,
  checkDropMessageContent,
  dropAccountBlock,
  dropMessageIdempotencyKey,
  dropMessagePurgeAfter,
  dropRoomClock,
  rateLimitKey,
  toDropMessagePayload,
  type DropMessagePayload,
  type DropSendMessageInput,
  type LogContext,
} from "@ud-nexus/core";
import type { Redis } from "ioredis";

import type { DropStore } from "./store";
import { uuidV7 } from "./uuid-v7";

const MS_PER_SECOND = 1000;

export interface SendMessageDeps {
  readonly store: DropStore;
  readonly redis: Redis;
  readonly now: () => Date;
  readonly logger: {
    readonly error: (message: string, error?: unknown, context?: LogContext) => void;
  };
}

export interface SentMessage {
  readonly messageId: string;
  /** `null` khi là lần gửi lại của tin đã lưu: không phát cho phòng lần nữa. */
  readonly payload: DropMessagePayload | null;
}

async function assertSenderAllowed(deps: SendMessageDeps, userId: string, at: Date) {
  const sender = await deps.store.findSender(userId);
  if (sender === null) throw new ApiError("UNAUTHENTICATED");
  // Cùng mã lỗi với API-46/API-47. SUSPENDED đã bị chặn ở bước tra phiên trước đó (authorizeSocket).
  const block = dropAccountBlock(sender, at);
  if (block !== null) throw new ApiError(block);
  if (!sender.hasChatConsent) {
    throw new ApiError("CONSENT_REQUIRED", {
      message: "Cần đồng ý lưu lịch sử thảo luận (CHAT_HISTORY) trước khi gửi tin.",
      hint: "Mở màn hình chấp thuận và xác nhận mục đích CHAT_HISTORY.",
    });
  }
}

/**
 * Một bước nguyên tử trên Redis: clientMsgId đã có messageId thì trả id đó, không tính vào giới hạn
 * 1 tin/giây; chưa có thì tính một lượt rồi mới giữ id mới. Tách hai lệnh thì hai lượt đồng thời cùng
 * clientMsgId tranh nhau lượt giới hạn và một lượt nhận RATE_LIMITED thay vì id cũ (WS-04).
 * KEYS: khóa chống trùng, khóa giới hạn. ARGV: id đề xuất, hạn chống trùng (giây), cửa sổ giới hạn (ms).
 */
const CLAIM_MESSAGE_SCRIPT = `
local existing = redis.call('GET', KEYS[1])
if existing then return {'DUPLICATE', existing} end
if not redis.call('SET', KEYS[2], '1', 'PX', ARGV[3], 'NX') then return {'RATE_LIMITED'} end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return {'NEW', ARGV[1]}
`;

/**
 * Cấp messageId cho clientMsgId trước khi lưu và giữ suốt thời hạn chống trùng. Gửi lại dùng đúng id đó,
 * nên khóa chính chặn bản trùng kể cả khi Redis hoặc tiến trình lỗi giữa chừng: không cần ghi Redis
 * thêm lần nào sau khi tin đã lưu. Mỗi id chỉ được cấp sau khi qua giới hạn, nên lượt trùng bỏ qua
 * giới hạn vẫn không lưu thêm được tin nào ngoài tin của id đó.
 */
async function claimMessageId(redis: Redis, key: string, userId: string, at: Date) {
  const rule = RATE_LIMIT_RULES.dropMessage;
  const reply = (await redis.eval(
    CLAIM_MESSAGE_SCRIPT,
    2,
    key,
    rateLimitKey(rule, `user:${userId}`),
    uuidV7(at),
    DROP_MESSAGE_IDEMPOTENCY_TTL_SECONDS,
    rule.windowSeconds * MS_PER_SECOND,
  )) as [string, string?];
  const [outcome, messageId] = reply;
  if (outcome === "RATE_LIMITED") {
    throw new ApiError("RATE_LIMITED", { details: { retryAfterSeconds: rule.windowSeconds } });
  }
  if (messageId === undefined) throw new Error(`Kết quả lạ khi giữ messageId: ${outcome}`);
  return messageId;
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
  const messageId = await claimMessageId(deps.redis, key, userId, at);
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
