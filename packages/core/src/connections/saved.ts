// Kênh kết nối ẩn danh 7 ngày sau Phiên ghép đội (N04, QT1, QT5, QT11, QT12, T-100). Chính sách thời hạn
// của loại kênh SAVED nằm ở đây, tách khỏi kênh FEED 72 giờ. Web (API-53 → API-55) và Realtime
// (adapter /connections) dùng chung; mọi truy cập IO đi qua `SavedMessagePorts` do từng app cấp.
import { z } from "zod";

import { ApiError } from "../api/errors";
import { RATE_LIMIT_RULES, rateLimitKey } from "../api/rate-limit";
import {
  checkDropMessageContent,
  dropMessagePurgeAfter,
  type DropContentViolation,
} from "../drop/room";
import { dropAccountBlock, type DropAccountStatus } from "../drop/registration";

import {
  CHANNEL_MESSAGE_IDEMPOTENCY_TTL_SECONDS,
  channelMessageIdempotencyKey,
  type ChannelMessageCreatedPayload,
  type ChannelStatusChangedPayload,
  type SendChannelMessageInput,
} from "./channel";

export const SAVED_CONNECTION_STATUSES = ["OPEN", "EXPIRED", "CLOSED"] as const;
export type SavedConnectionStatus = (typeof SAVED_CONNECTION_STATUSES)[number];

export const savedConnectionStatusSchema = z.enum(SAVED_CONNECTION_STATUSES);

export interface SavedConnectionState {
  /** Trạng thái đã ghi trong CSDL; Worker có thể chưa kịp chuyển OPEN sang EXPIRED. */
  readonly status: string;
  readonly expiresAt: Date;
}

/**
 * Trạng thái hiệu lực tại `now` (QT5, N04): kênh OPEN mà đã qua `expires_at` là EXPIRED, không phụ thuộc
 * Worker đã chạy hay chưa. Đúng mốc `expires_at` là đã hết hạn, nên kênh mở đúng 7 ngày.
 */
export function effectiveSavedStatus(
  connection: SavedConnectionState,
  now: Date,
): SavedConnectionStatus {
  if (connection.status === "CLOSED") return "CLOSED";
  if (connection.status === "EXPIRED") return "EXPIRED";
  return now >= connection.expiresAt ? "EXPIRED" : "OPEN";
}

/** WS-16 cho kênh SAVED: không có cửa sổ chọn Xem danh tính, không lộ danh tính. */
export function savedStatusPayload(
  channelId: string,
  connection: SavedConnectionState,
  now: Date,
): ChannelStatusChangedPayload {
  return {
    channelType: "SAVED",
    channelId,
    status: effectiveSavedStatus(connection, now),
    expiresAt: connection.expiresAt.toISOString(),
    choiceDeadlineAt: null,
    revealed: false,
  };
}

/** Dữ liệu của người gọi trong kênh; chỉ hai người quyết định của phòng nguồn là hai bên (QT5). */
export interface SavedConnectionAccess extends SavedConnectionState {
  readonly connectionId: string;
  readonly participantId: string;
  readonly alias: string;
}

export interface SavedSender extends DropAccountStatus {
  /** Đã chấp thuận CHAT_HISTORY ở phiên bản hiện hành và chưa rút (QT12). */
  readonly hasChatConsent: boolean;
}

export interface NewSavedMessage {
  /** Cấp trước khi lưu để gửi lại không tạo bản trùng. */
  readonly id: string;
  readonly connectionId: string;
  readonly participantId: string;
  readonly body: string;
  readonly createdAt: Date;
  readonly purgeAfter: Date;
}

export interface SavedMessagePorts {
  findAccess(connectionId: string, userId: string): Promise<SavedConnectionAccess | null>;
  findSender(userId: string): Promise<SavedSender | null>;
  /** messageId đã giữ cho clientMsgId này (Redis msg_idem), nếu có. */
  findReservedMessageId(
    userId: string,
    connectionId: string,
    clientMsgId: string,
  ): Promise<string | null>;
  hasMessage(messageId: string): Promise<boolean>;
  /** Giữ lượt gửi 1 tin/giây theo tài khoản (chung Web + Realtime); chỉ miễn gửi lại cùng clientMsgId trong cùng kênh. */
  claimSendSlot(userId: string, connectionId: string, clientMsgId: string): Promise<boolean>;
  /** Giữ messageId cho clientMsgId (nguyên tử); gửi đồng thời cùng clientMsgId nhận cùng một id. */
  claimMessageId(
    userId: string,
    connectionId: string,
    clientMsgId: string,
    now: Date,
  ): Promise<string>;
  /** `false` khi tin mang id này đã được lưu. */
  createMessage(message: NewSavedMessage): Promise<boolean | null>;
}

export interface SavedSendResult {
  readonly messageId: string;
  /** `null` khi gửi lại: tin đã được phát lần đầu. */
  readonly payload: ChannelMessageCreatedPayload | null;
}

export function contentFilteredError(violation: DropContentViolation): ApiError {
  return new ApiError("CONTENT_FILTERED", { details: { ...violation } });
}

/**
 * Gửi một tin vào kênh SAVED (API-54 POST, WS-14). Thứ tự: người ngoài kênh NOT_FOUND → gửi lại trả
 * messageId cũ → kênh không còn OPEN (CONNECTION_NOT_OPEN) → tài khoản (QT1, QT11, QT12) → lọc thông
 * tin liên hệ (QT5) → lưu. Kiểm hạn theo `now` của lúc gửi, nên tin gửi sau mốc 7 ngày bị từ chối dù
 * Worker chưa đổi trạng thái.
 */
export async function sendSavedConnectionMessage(
  ports: SavedMessagePorts,
  input: Pick<SendChannelMessageInput, "clientMsgId" | "text"> & {
    readonly channelId: string;
    readonly userId: string;
    readonly now: Date;
  },
): Promise<SavedSendResult> {
  const access = await ports.findAccess(input.channelId, input.userId);
  if (access === null) throw new ApiError("NOT_FOUND");

  const reserved = await ports.findReservedMessageId(
    input.userId,
    access.connectionId,
    input.clientMsgId,
  );
  if (reserved !== null && (await ports.hasMessage(reserved))) {
    return { messageId: reserved, payload: null };
  }
  if (effectiveSavedStatus(access, input.now) !== "OPEN") throw new ApiError("CONNECTION_NOT_OPEN");

  const sender = await ports.findSender(input.userId);
  if (sender === null) throw new ApiError("UNAUTHENTICATED");
  const block = dropAccountBlock(sender, input.now);
  if (block !== null) throw new ApiError(block);
  if (!sender.hasChatConsent) {
    throw new ApiError("CONSENT_REQUIRED", {
      message: "Cần đồng ý lưu lịch sử thảo luận (CHAT_HISTORY) trước khi gửi tin.",
      hint: "Mở màn hình chấp thuận và xác nhận mục đích CHAT_HISTORY.",
    });
  }
  const violation = checkDropMessageContent(input.text);
  if (violation !== null) throw contentFilteredError(violation);

  const slotAllowed = await ports.claimSendSlot(
    input.userId,
    access.connectionId,
    input.clientMsgId,
  );
  if (!slotAllowed) {
    throw new ApiError("RATE_LIMITED", {
      details: { retryAfterSeconds: RATE_LIMIT_RULES.savedChannelMessage.windowSeconds },
    });
  }

  const messageId = await ports.claimMessageId(
    input.userId,
    access.connectionId,
    input.clientMsgId,
    input.now,
  );
  const isNew = await ports.createMessage({
    id: messageId,
    connectionId: access.connectionId,
    participantId: access.participantId,
    body: input.text,
    createdAt: input.now,
    purgeAfter: dropMessagePurgeAfter(input.now),
  });
  if (isNew === null) throw new ApiError("CONNECTION_NOT_OPEN");
  if (!isNew) return { messageId, payload: null };
  return {
    messageId,
    payload: {
      channelType: "SAVED",
      channelId: access.connectionId,
      messageId,
      alias: access.alias,
      text: input.text,
      createdAt: input.now.toISOString(),
    },
  };
}

/** Phần của ioredis mà cổng chống gửi trùng và giới hạn tần suất cần. */
export interface MessageClaimRedis {
  get(key: string): Promise<string | null>;
  set(
    key: string,
    value: string,
    mode: "EX" | "PX",
    duration: number,
    flag: "NX",
  ): Promise<"OK" | null>;
}

/** UUIDv7 (RFC 9562) để cấp messageId trước khi lưu; khóa chính của bảng tin là UUIDv7 (CONTRACT.md). */
export function newUuidV7(at: Date): string {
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

/**
 * Cổng chống gửi trùng bằng Redis `msg_idem` (CONTRACT.md, không thêm client_msg_id vào bảng tin): giữ
 * messageId cho clientMsgId 24 giờ bằng SET NX, nên hai lượt đồng thời cùng clientMsgId nhận cùng một id
 * và khóa chính chặn bản trùng.
 */
export function createSavedClaimPorts(
  redis: MessageClaimRedis,
  newId: (at: Date) => string = newUuidV7,
): Pick<SavedMessagePorts, "findReservedMessageId" | "claimSendSlot" | "claimMessageId"> {
  const keyOf = (userId: string, connectionId: string, clientMsgId: string) =>
    channelMessageIdempotencyKey(userId, "SAVED", connectionId, clientMsgId);
  const rateRule = RATE_LIMIT_RULES.savedChannelMessage;
  return {
    findReservedMessageId: (userId, connectionId, clientMsgId) =>
      redis.get(keyOf(userId, connectionId, clientMsgId)),
    claimSendSlot: async (userId, connectionId, clientMsgId) => {
      const normalized = keyOf(userId, connectionId, clientMsgId);
      const key = rateLimitKey(rateRule, `user:${userId}`);
      const claimed = await redis.set(key, normalized, "PX", rateRule.windowSeconds * 1000, "NX");
      if (claimed === "OK") return true;
      return (await redis.get(key)) === normalized;
    },
    claimMessageId: async (userId, connectionId, clientMsgId, now) => {
      const key = keyOf(userId, connectionId, clientMsgId);
      const proposed = newId(now);
      const isClaimed = await redis.set(
        key,
        proposed,
        "EX",
        CHANNEL_MESSAGE_IDEMPOTENCY_TTL_SECONDS,
        "NX",
      );
      if (isClaimed === "OK") return proposed;
      const existing = await redis.get(key);
      return existing ?? proposed;
    },
  };
}
