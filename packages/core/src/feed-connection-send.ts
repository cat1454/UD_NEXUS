// Quy tắc gửi tin vào kênh FEED, dùng chung cho API-65 (Web) và WS-14 (Realtime) để hai đường không lệch
// nhau (T-104, QT1, QT5, QT11). Hàm thuần: CSDL và Redis đi qua cổng do nơi gọi truyền vào.
import { ApiError } from "./api/errors";
import { RATE_LIMIT_RULES, rateLimitKey } from "./api/rate-limit";
import {
  channelMessageIdempotencyKey,
  CHANNEL_MESSAGE_IDEMPOTENCY_TTL_SECONDS,
} from "./connections/channel";
import type { AnonymousAccount } from "./drop/room";
import { assertFeedWriter, checkFeedText } from "./feed";
import { canSendChannelMessage, feedMessagePurgeAfter } from "./feed-connection";

/** Dữ kiện của kênh và người gửi, đọc trong cùng giao dịch đã khóa dòng kênh. */
export interface FeedChannelFacts {
  readonly id: string;
  readonly status: string;
  readonly requestExpiresAt: Date;
  readonly expiresAt: Date | null;
  readonly revealDeadline: Date | null;
  readonly isBlocked: boolean;
  /** Bài còn VISIBLE; bài bị ẩn do báo cáo (AUTO_HIDDEN) thì kênh tạm ngừng nhận tin. */
  readonly isPostVisible: boolean;
  readonly sender: AnonymousAccount;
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
    readonly body: string;
    readonly createdAt: Date;
    readonly purgeAfter: Date;
  }): Promise<FeedStoredMessage>;
}

export interface FeedChannelStore {
  /** Mở giao dịch, khóa dòng kênh rồi chạy `run`; lỗi thì rollback. */
  transaction<T>(
    channelId: string,
    userId: string,
    run: (tx: FeedChannelTx) => Promise<T>,
  ): Promise<T>;
}

/**
 * Cổng Redis của gửi tin. msg_idem (CONTRACT.md): gửi lại cùng clientMsgId trong 24 giờ nhận lại tin cũ.
 * `claimSendSlot`: giữ khóa giới hạn `windowMs` (SET NX PX); `false` khi khóa đang có. Web và Realtime dùng
 * cùng khóa nên giới hạn tính chung cho HTTP và Socket.IO.
 */
export interface MessageIdempotency {
  get(key: string): Promise<string | null>;
  set(key: string, messageId: string, ttlSeconds: number): Promise<void>;
  claimSendSlot(key: string, windowMs: number): Promise<boolean>;
}

const MS_PER_SECOND = 1000;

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
  return store.transaction(channelId, userId, async (tx) => {
    const facts = tx.facts;
    if (facts === null) throw new ApiError("NOT_FOUND");

    // Trước các kiểm tra trạng thái: gửi lại tin đã lưu sau khi kênh hết hạn vẫn nhận được messageId.
    const reserved = key === null ? null : await idempotency.get(key);
    const earlier = reserved === null ? null : await tx.findMessage(reserved);
    if (earlier !== null) {
      return {
        messageId: earlier.id,
        alias: facts.senderAlias,
        text: earlier.body,
        createdAt: earlier.createdAt,
        isReplay: true,
      };
    }

    assertFeedWriter(facts.sender, now);
    if (facts.isBlocked) throw new ApiError("ALIAS_BLOCKED");
    if (!facts.isPostVisible || !canSendChannelMessage(facts, now)) {
      throw new ApiError("CONNECTION_NOT_OPEN");
    }
    checkFeedText(text);
    const rule = RATE_LIMIT_RULES.feedChannelMessage;
    const slot = rateLimitKey(rule, `user:${userId}`);
    if (!(await idempotency.claimSendSlot(slot, rule.windowSeconds * MS_PER_SECOND))) {
      throw new ApiError("RATE_LIMITED", { details: { retryAfterSeconds: rule.windowSeconds } });
    }

    const message = await tx.createMessage({
      body: text,
      createdAt: now,
      purgeAfter: feedMessagePurgeAfter(now),
    });
    if (key !== null) {
      await idempotency.set(key, message.id, CHANNEL_MESSAGE_IDEMPOTENCY_TTL_SECONDS);
    }
    return {
      messageId: message.id,
      alias: facts.senderAlias,
      text: message.body,
      createdAt: message.createdAt,
      isReplay: false,
    };
  });
}
