// Hợp đồng API-11 và API-53 → API-55: Thẻ tổng kết và kênh kết nối ẩn danh 7 ngày (N04, QT1, QT5, QT11, T-100).
import {
  cursorPageSchema,
  cursorQuerySchema,
  pageQuerySchema,
  paginatedSchema,
  savedConnectionStatusSchema,
  sendChannelMessageSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";
import { channelUnreadFields, markReadBody } from "@/lib/channel-unread/shared";

const TAGS = ["Phiên ghép đội"] as const;
const channelParams = z.object({ savedConnectionId: z.uuid() });
const NOT_A_PARTY =
  "Người không phải một trong hai bên của kênh (và kênh không tồn tại) đều nhận `404 NOT_FOUND`.";

const takeawayCardSchema = z.object({
  takeawayCardId: z.uuid(),
  roomId: z.uuid().nullable(),
  prompt: z.string(),
  ownStatement: z.string(),
  pinnedPoints: z.array(z.object({ alias: z.string().nullable(), body: z.string() })),
  isPublic: z.boolean(),
  createdAt: z.iso.datetime(),
});

export const listTakeawayCardsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/me/takeaway-cards",
  operationId: "API-11",
  summary: "Kho Thẻ tổng kết thảo luận",
  description: [
    "Chỉ trả thẻ của chính người gọi, mới nhất trước. Mỗi thẻ có đề bài, nhận định của chính mình và các ý đã ghim; ý của người không lộ diện chỉ kèm bí danh (QT5, QT11). Không bao giờ có email, MSSV hay liên hệ.",
  ].join("\n\n"),
  tags: TAGS,
  query: pageQuerySchema,
  response: {
    status: 200,
    description: "Danh sách thẻ",
    schema: paginatedSchema(takeawayCardSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

const savedConnectionSchema = z.object({
  savedConnectionId: z.uuid(),
  peerAlias: z.string(),
  status: savedConnectionStatusSchema,
  expiresAt: z.iso.datetime(),
});

export const listSavedConnectionsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/saved-connections",
  operationId: "API-53",
  summary: "Danh sách kênh kết nối ẩn danh 7 ngày",
  description: [
    "Lọc theo `savedConnectionId` để mở trực tiếp một kênh. Kênh của chính người gọi, mới nhất trước (tối đa 100). `status` là trạng thái hiệu lực theo giờ máy chủ: kênh OPEN đã qua `expiresAt` được trả là `EXPIRED` dù Worker chưa kịp chuyển. Chỉ trả bí danh của bên kia (QT5).",
  ].join("\n\n"),
  tags: TAGS,
  query: z.object({
    status: savedConnectionStatusSchema.optional(),
    savedConnectionId: z.uuid().optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách kênh, mỗi kênh kèm `unreadCount` và `lastMessage` rút gọn (T-367)",
    schema: z.array(savedConnectionSchema.extend(channelUnreadFields)),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

const savedMessageSchema = z.object({
  messageId: z.uuid(),
  alias: z.string(),
  text: z.string(),
  createdAt: z.iso.datetime(),
  isMine: z.boolean(),
});

export const listSavedMessagesEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/saved-connections/{savedConnectionId}/messages",
  operationId: "API-54",
  summary: "Đọc tin nhắn kênh kết nối 7 ngày",
  description: [
    "Phân trang con trỏ, mới nhất trước: `before` lấy từ `nextCursor` của trang trước. Hai bên vẫn đọc được lịch sử khi kênh đã hết hạn hoặc đã đóng (chưa tới hạn xóa theo `purge_after`); tin đang tạm ẩn vì bị báo cáo không trả (QT11).",
    NOT_A_PARTY,
  ].join("\n\n"),
  tags: TAGS,
  params: channelParams,
  query: cursorQuerySchema.extend({ before: z.uuid().optional() }),
  response: {
    status: 200,
    description: "Trang tin nhắn",
    schema: cursorPageSchema(savedMessageSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});

const sendMessageBody = sendChannelMessageSchema.pick({ clientMsgId: true, text: true });
const sentSchema = z.object({ messageId: z.uuid() });

export const sendSavedMessageEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/saved-connections/{savedConnectionId}/messages",
  operationId: "API-54-post",
  summary: "Gửi tin vào kênh kết nối 7 ngày",
  description: [
    "Cùng dịch vụ với Socket.IO `send_channel_message` (WS-14). Chỉ gửi được khi kênh còn OPEN theo giờ máy chủ (đúng 7 ngày kể từ lúc mở); sau đó `409 CONNECTION_NOT_OPEN`. `clientMsgId` chống gửi trùng 24 giờ bằng Redis `msg_idem`: gửi lại trả `200` với `messageId` cũ, không lưu thêm.",
    "Chặn thông tin liên hệ (`400 CONTENT_FILTERED`), tài khoản bị hạn chế ẩn danh (`403 ANON_RESTRICTED`), chưa chấp thuận CHAT_HISTORY (`CONSENT_REQUIRED`), quá 1 tin/giây (`429 RATE_LIMITED`).",
    NOT_A_PARTY,
  ].join("\n\n"),
  tags: TAGS,
  params: channelParams,
  body: sendMessageBody,
  response: { status: 201, description: "Đã lưu tin", schema: sentSchema },
  alternateResponses: [
    { status: 200, description: "Gửi lại, trả messageId cũ", schema: sentSchema },
  ],
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "ANON_RESTRICTED",
    "CONSENT_REQUIRED",
    "CONTENT_FILTERED",
    "NOT_FOUND",
    "CONNECTION_NOT_OPEN",
    "RATE_LIMITED",
  ],
});

export const closeSavedConnectionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/saved-connections/{savedConnectionId}/close",
  operationId: "API-55",
  summary: "Đóng kênh kết nối 7 ngày",
  description: [
    "Một trong hai bên đóng kênh; gọi lại không đổi gì. Bên kia chỉ nhận trạng thái `CLOSED`, không có lý do (QT5). Lịch sử vẫn giữ tới hạn xóa.",
    NOT_A_PARTY,
  ].join("\n\n"),
  tags: TAGS,
  params: channelParams,
  response: {
    status: 200,
    description: "Kênh đã đóng",
    schema: z.object({ status: z.literal("CLOSED") }),
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});

export const markSavedConnectionReadEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/saved-connections/{savedConnectionId}/read",
  operationId: "API-176",
  summary: "Đánh dấu đã đọc kênh kết nối 7 ngày",
  description: [
    "Dời mốc đã đọc của tôi tới `messageId` (hoặc tin mới nhất). Mốc chỉ tiến; gọi lặp không lỗi. Tab khác của tôi nhận WS-22 để cập nhật số (T-367).",
    NOT_A_PARTY,
  ].join("\n\n"),
  tags: TAGS,
  params: channelParams,
  body: markReadBody,
  response: { status: 204, description: "Đã đánh dấu" },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});
