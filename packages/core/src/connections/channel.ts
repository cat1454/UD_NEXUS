// Hợp đồng namespace /connections dùng chung cho kênh SAVED (7 ngày sau Phiên ghép đội) và kênh FEED
// (72 giờ trên Bảng tin) (WS-13 → WS-16, N04, N06, N07). Chính sách thời hạn nằm ở adapter của từng loại
// kênh, không ở đây. Web phát sau khi giao dịch commit qua Redis Pub/Sub (CONNECTIONS_BRIDGE_CHANNEL);
// mọi tiến trình Realtime nghe kênh này và phát cục bộ cho socket của mình.
import { z } from "zod";

export const CONNECTIONS_NAMESPACE = "/connections";

export const CONNECTION_EVENTS = {
  joinChannel: "join_channel",
  sendChannelMessage: "send_channel_message",
  channelMessageCreated: "channel_message_created",
  channelStatusChanged: "channel_status_changed",
} as const;

export const CONNECTION_CHANNEL_TYPES = ["SAVED", "FEED"] as const;
export type ConnectionChannelType = (typeof CONNECTION_CHANNEL_TYPES)[number];

/** Kênh Redis Pub/Sub, không phải tên phòng Socket.IO. */
export const CONNECTIONS_BRIDGE_CHANNEL = "connections:events";
/** Như WS-04: clientMsgId được nhớ 24 giờ để gửi lại không nhân bản tin (msg_idem trong CONTRACT.md). */
export const CHANNEL_MESSAGE_IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;
export const CHANNEL_MESSAGE_MAX_LENGTH = 1000;

/** Phòng Socket.IO của một kênh: chỉ socket đã qua kiểm quyền của adapter mới vào được. */
export function connectionChannelRoom(type: ConnectionChannelType, channelId: string): string {
  return `connection-channel:${type}:${channelId.trim().toLowerCase()}`;
}

export function channelMessageIdempotencyKey(
  userId: string,
  type: ConnectionChannelType,
  channelId: string,
  clientMsgId: string,
): string {
  return `msg_idem:${userId}:${type}:${channelId.toLowerCase()}:${clientMsgId.toLowerCase()}`;
}

const idSchema = z.uuid().transform((value) => value.toLowerCase());
const typeSchema = z.enum(CONNECTION_CHANNEL_TYPES);

/** WS-13. */
export const joinChannelSchema = z.strictObject({ channelType: typeSchema, channelId: idSchema });

/** WS-14; trường lạ (userId, alias) bị từ chối. */
export const sendChannelMessageSchema = z.strictObject({
  channelType: typeSchema,
  channelId: idSchema,
  clientMsgId: idSchema,
  text: z
    .string()
    .transform((text) => text.trim())
    .refine((text) => text.length > 0, { message: "Tin nhắn không được để trống." })
    .refine((text) => !/^[\s\p{Cc}\p{Cf}]*$/u.test(text), {
      message: "Tin nhắn không được để trống.",
    })
    .refine((text) => Array.from(text).length <= CHANNEL_MESSAGE_MAX_LENGTH, {
      message: `Tin nhắn tối đa ${CHANNEL_MESSAGE_MAX_LENGTH} ký tự.`,
    })
    .refine((text) => !text.includes("\u0000"), { message: "Tin nhắn chứa ký tự không hợp lệ." }),
});
export type SendChannelMessageInput = z.output<typeof sendChannelMessageSchema>;

/** WS-15. Không có userId: người nhận chỉ thấy bí danh. */
export interface ChannelMessageCreatedPayload {
  readonly channelType: ConnectionChannelType;
  readonly channelId: string;
  readonly messageId: string;
  readonly alias: string;
  readonly text: string;
  readonly createdAt: string;
}

/** WS-16. Chỉ báo trạng thái; danh tính (nếu REVEALED) đọc qua API có kiểm quyền. */
export interface ChannelStatusChangedPayload {
  readonly channelType: ConnectionChannelType;
  readonly channelId: string;
  readonly status: string;
  readonly expiresAt: string | null;
  readonly choiceDeadlineAt: string | null;
  readonly revealed: boolean;
}

const messageSchema = z.object({
  channelType: typeSchema,
  channelId: idSchema,
  messageId: z.string(),
  alias: z.string(),
  text: z.string(),
  createdAt: z.string(),
});
const statusSchema = z.object({
  channelType: typeSchema,
  channelId: idSchema,
  status: z.string(),
  expiresAt: z.string().nullable(),
  choiceDeadlineAt: z.string().nullable(),
  revealed: z.boolean(),
});

const bridgeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("channel_message_created"), payload: messageSchema }),
  z.object({ type: z.literal("channel_status_changed"), payload: statusSchema }),
]);
export type ConnectionsBridgeMessage = z.infer<typeof bridgeSchema>;

export function connectionsBridgeMessage(message: ConnectionsBridgeMessage): string {
  return JSON.stringify(message);
}

/** Sai định dạng thì trả `null` để nơi nghe ghi log và bỏ qua. */
export function parseConnectionsBridgeMessage(raw: string): ConnectionsBridgeMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = bridgeSchema.safeParse(parsed);
  return result.success ? result.data : null;
}
