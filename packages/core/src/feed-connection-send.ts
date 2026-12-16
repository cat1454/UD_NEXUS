// Quy tắc gửi tin vào kênh FEED, dùng chung cho API-65 (Web) và WS-14 (Realtime) để hai đường không lệch
// nhau (T-104, QT1, QT5, QT11, QT12). Hàm thuần: mọi IO Redis nằm ngoài giao dịch CSDL (ADR-30).
import { ApiError } from "./api/errors";
import { RATE_LIMIT_RULES, rateLimitKey } from "./api/rate-limit";
import {
  channelMessageIdempotencyKey,
  CHANNEL_MESSAGE_IDEMPOTENCY_TTL_SECONDS,
} from "./connections/channel";
import type { AnonymousAccount } from "./drop/room";
import { assertFeedWriter, checkFeedText } from "./feed";
import { canSendChannelMessage, feedMessagePurgeAfter } from "./feed-connection";

export interface FeedChannelSender extends AnonymousAccount {
  /** Đã chấp thuận CHAT_HISTORY ở phiên bản hiện hành và chưa rút (QT12). */
  readonly hasChatConsent: boolean;
}

/** Dữ kiện của kênh và người gửi, đọc từ CSDL. */
export interface FeedChannelFacts {
  readonly id: string;
  readonly status: string;
  readonly requestExpiresAt: Date;
  readonly expiresAt: Date | null;
  readonly revealDeadline: Date | null;
  readonly isBlocked: boolean;
  /** Bài còn VISIBLE; bài bị ẩn do báo cáo (AUTO_HIDDEN) thì kênh tạm ngừng nhận tin. */
  readonly isPostVisible: boolean;
  readonly sender: FeedChannelSender;
  /** Bí danh của người gửi trong bài đăng. */
  readonly senderAlias: string;
}

export interface FeedStoredMessage {
  readonly id: string;
  readonly body: string;
  readonly createdAt: Date;
}

export interface FeedChannelTx {
  /** `null` khi người gửi không thuộc kênh. */
  readonly facts: FeedChannelFacts | null;
  findMessage(id: string): Promise<FeedStoredMessage | null>;
  createMessage(data: {
    readonly id: string;
    readonly body: string;
    readonly createdAt: Date;
    readonly purgeAfter: Date;
  }): Promise<{ readonly message: FeedStoredMessage; readonly isNew: boolean }>;
}

export interface FeedChannelStore {
  /** Đọc dữ kiện bên ngoài khóa FOR UPDATE để xác thực và kiểm Redis trước khi khóa dòng kênh. */
  findAccess(channelId: string, userId: string): Promise<FeedChannelFacts | null>;
  findMessage(channelId: string, userId: string, id: string): Promise<FeedStoredMessage | null>;
  /** Mở giao dịch ngắn, khóa dòng kênh rồi chạy `run` (không gọi Redis bên trong — ADR-30). */
  transaction<T>(
    channelId: string,
    userId: string,
    run: (tx: FeedChannelTx) => Promise<T>,
  ): Promise<T>;
}

/**
 * Cổng Redis của gửi tin (gọi ngoài giao dịch PG — ADR-30).
 * - `get` / `claimId`: msg_idem 24 giờ (SET NX EX) cấp messageId thống nhất cho cùng clientMsgId.
 * - `claimSendSlot`: giữ khóa giới hạn 1 tin/giây (SET NX PX); cùng `token` (clientMsgId) không tự chặn.
 */
export interface MessageIdempotency {
  get(key: string): Promise<string | null>;
  claimId(key: string, proposedId: string, ttlSeconds: number): Promise<string>;
  claimSendSlot(key: string, windowMs: number, token?: string): Promise<boolean>;
}

const MS_PER_SECOND = 1000;

/** UUIDv7 (RFC 9562) cấp trước khi lưu để khóa chính chống gửi trùng nguyên tử. */
function newFeedMessageId(at: Date): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const view = new DataView(bytes.buffer);
  view.setUint32(0, Math.floor(at.getTime() / 0x10000));
  view.setUint16(4, at.getTime() % 0x10000);
  bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f);
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

function assertCanSend(facts: FeedChannelFacts, text: string, now: Date): void {
  assertFeedWriter(facts.sender, now);
  if (!facts.sender.hasChatConsent) {
    throw new ApiError("CONSENT_REQUIRED", {
      message: "Cần đồng ý lưu lịch sử thảo luận (CHAT_HISTORY) trước khi gửi tin.",
      hint: "Mở màn hình chấp thuận và xác nhận mục đích CHAT_HISTORY.",
    });
  }
  if (facts.isBlocked) throw new ApiError("ALIAS_BLOCKED");
  if (!facts.isPostVisible || !canSendChannelMessage(facts, now)) {
    throw new ApiError("CONNECTION_NOT_OPEN");
  }
  checkFeedText(text);
}

export interface FeedChannelSendRequest {
  readonly channelId: string;
  readonly userId: string;
  readonly clientMsgId?: string | undefined;
  readonly text: string;
  readonly now: Date;
}

export interface FeedChannelSendResult {
  readonly messageId: string;
  readonly alias: string;
  readonly text: string;
  readonly createdAt: Date;
  /** Gửi lại: tin đã có từ lần đầu, không phát sự kiện lần nữa. */
  readonly isReplay: boolean;
}

export async function sendFeedChannelMessage(
  store: FeedChannelStore,
  idempotency: MessageIdempotency,
  request: FeedChannelSendRequest,
): Promise<FeedChannelSendResult> {
  const { channelId, userId, clientMsgId, text, now } = request;
  const key =
    clientMsgId === undefined
      ? null
      : channelMessageIdempotencyKey(userId, "FEED", channelId, clientMsgId);

  // Bước 1 (ngoài khóa PG): kiểm tư cách hai bên và gửi lại (replay) trước khi chạm rate-limit.
  const initial = await store.findAccess(channelId, userId);
  if (initial === null) throw new ApiError("NOT_FOUND");
  if (key !== null) {
    const reserved = await idempotency.get(key);
    if (reserved !== null) {
      const earlier = await store.findMessage(channelId, userId, reserved);
      if (earlier !== null) {
        return {
          messageId: earlier.id,
          alias: initial.senderAlias,
          text: earlier.body,
          createdAt: earlier.createdAt,
          isReplay: true,
        };
      }
    }
  }
  assertCanSend(initial, text, now);

  // Bước 2 (Redis ngoài giao dịch PG — ADR-30): giới hạn 1 tin/giây và cấp messageId thống nhất.
  const rule = RATE_LIMIT_RULES.feedChannelMessage;
  const slot = rateLimitKey(rule, `user:${userId}`);
  const slotToken = clientMsgId?.toLowerCase();
  if (!(await idempotency.claimSendSlot(slot, rule.windowSeconds * MS_PER_SECOND, slotToken))) {
    throw new ApiError("RATE_LIMITED", { details: { retryAfterSeconds: rule.windowSeconds } });
  }
  const proposedId = newFeedMessageId(now);
  const messageId =
    key === null
      ? proposedId
      : await idempotency.claimId(key, proposedId, CHANNEL_MESSAGE_IDEMPOTENCY_TTL_SECONDS);

  // Bước 3 (giao dịch PG ngắn, chỉ CSDL): khóa dòng kênh, kiểm lại và ghi tin nguyên tử theo PK.
  return store.transaction(channelId, userId, async (tx) => {
    const facts = tx.facts;
    if (facts === null) throw new ApiError("NOT_FOUND");
    const existing = await tx.findMessage(messageId);
    if (existing !== null) {
      return {
        messageId: existing.id,
        alias: facts.senderAlias,
        text: existing.body,
        createdAt: existing.createdAt,
        isReplay: true,
      };
    }
    assertCanSend(facts, text, now);
    const { message, isNew } = await tx.createMessage({
      id: messageId,
      body: text,
      createdAt: now,
      purgeAfter: feedMessagePurgeAfter(now),
    });
    return {
      messageId: message.id,
      alias: facts.senderAlias,
      text: message.body,
      createdAt: message.createdAt,
      isReplay: !isNew,
    };
  });
}
