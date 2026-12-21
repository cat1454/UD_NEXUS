import {
  FEED_CONNECTION_BOXES,
  FEED_CONNECTION_MESSAGE_MAX_LENGTH,
  cursorPageSchema,
  cursorQuerySchema,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";
import { channelUnreadFields, markReadBody } from "@/lib/channel-unread/shared";

const path = "/api/v1/connections";
const itemPath = "/api/v1/connections/{connectionId}";
const common = {
  tags: ["Kết nối Bảng tin"],
  errors: ["UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND", "ACCOUNT_SUSPENDED", "CSRF_INVALID"],
} as const;
const params = z.object({ connectionId: z.uuid() });
const status = z.enum(["REQUESTED", "REQUEST_EXPIRED", "OPEN", "EXPIRED", "CLOSED", "REVEALED"]);
const dateTime = z.iso.datetime();
const ok = (schema: z.ZodType) => ({ status: 200 as const, description: "Thành công", schema });

const connection = z.object({
  connectionId: z.uuid(),
  postId: z.uuid(),
  peerAlias: z.string(),
  status,
  requestExpiresAt: dateTime,
  expiresAt: dateTime.nullable(),
  choiceDeadlineAt: dateTime.nullable(),
  myRevealChoice: z.boolean(),
});
const message = z.object({
  messageId: z.uuid(),
  alias: z.string(),
  text: z.string(),
  createdAt: dateTime,
  isMine: z.boolean(),
});

export const requestConnection = defineEndpoint({
  ...common,
  path,
  method: "post",
  operationId: "API-61",
  summary: "Gửi yêu cầu Kết nối",
  body: z.strictObject({ commentId: z.uuid() }),
  response: { status: 201, description: "Đã gửi yêu cầu", schema: connection },
  errors: [
    ...common.errors,
    "ANON_RESTRICTED",
    "CONNECTION_REQUEST_EXISTS",
    "CONNECTION_LIMIT_REACHED",
    "ALIAS_BLOCKED",
    "RATE_LIMITED",
  ],
});
export const listConnections = defineEndpoint({
  ...common,
  path,
  method: "get",
  operationId: "API-62",
  summary: "Danh sách yêu cầu và kênh trao đổi của tôi",
  description:
    "Mỗi kênh kèm `unreadCount` (tin của bên kia sau mốc đã đọc, API-175) và `lastMessage` rút gọn; đếm gộp cho cả trang.",
  query: pageQuerySchema.extend({ box: z.enum(FEED_CONNECTION_BOXES).default("OPEN") }),
  response: ok(paginatedSchema(connection.extend(channelUnreadFields))),
});
export const markConnectionRead = defineEndpoint({
  ...common,
  path: `${itemPath}/read`,
  method: "put",
  operationId: "API-175",
  summary: "Đánh dấu đã đọc kênh trao đổi Bảng tin",
  description:
    "Dời mốc đã đọc của tôi tới `messageId` (hoặc tin mới nhất). Mốc chỉ tiến; gọi lặp không lỗi. Tab khác của tôi nhận WS-22 để cập nhật số.",
  params,
  body: markReadBody,
  response: { status: 204 as const, description: "Đã đánh dấu" },
});
export const acceptConnection = defineEndpoint({
  ...common,
  path: `${itemPath}/accept`,
  method: "post",
  operationId: "API-63",
  summary: "Chấp nhận yêu cầu Kết nối",
  params,
  response: ok(connection),
  errors: [
    ...common.errors,
    "ANON_RESTRICTED",
    "ALIAS_BLOCKED",
    "CONNECTION_NOT_OPEN",
    "CONNECTION_LIMIT_REACHED",
  ],
});
export const leaveConnection = defineEndpoint({
  ...common,
  path: `${itemPath}/leave`,
  method: "post",
  operationId: "API-64",
  summary: "Rời kênh trao đổi",
  params,
  response: ok(connection.pick({ connectionId: true, status: true })),
  errors: [...common.errors, "CONNECTION_NOT_OPEN"],
});
export const listMessages = defineEndpoint({
  ...common,
  path: `${itemPath}/messages`,
  method: "get",
  operationId: "API-65",
  summary: "Tin nhắn kênh trao đổi, phân trang con trỏ",
  params,
  query: cursorQuerySchema,
  response: ok(cursorPageSchema(message)),
});
export const sendMessage = defineEndpoint({
  ...common,
  path: `${itemPath}/messages`,
  method: "post",
  operationId: "API-65-post",
  summary: "Gửi tin nhắn vào kênh trao đổi",
  params,
  body: z.strictObject({
    text: z
      .string()
      .trim()
      .min(1)
      .refine((v) => !v.includes("\u0000"), "Tin nhắn chứa ký tự không hợp lệ.")
      .refine((v) => !/^[\s\p{Cc}\p{Cf}]*$/u.test(v), "Tin nhắn không được để trống.")
      .refine((v) => Array.from(v).length <= FEED_CONNECTION_MESSAGE_MAX_LENGTH, "Tin quá dài.")
      .meta({ maxLength: FEED_CONNECTION_MESSAGE_MAX_LENGTH }),
    clientMsgId: z.uuid().optional(),
  }),
  response: { status: 201, description: "Đã gửi", schema: message },
  errors: [
    ...common.errors,
    "ANON_RESTRICTED",
    "CONSENT_REQUIRED",
    "ALIAS_BLOCKED",
    "CONTENT_FILTERED",
    "CONNECTION_NOT_OPEN",
    "RATE_LIMITED",
  ],
});

const identity = z.object({
  userId: z.uuid(),
  displayName: z.string(),
  university: z.string().nullable(),
  contactEmail: z.email(),
});
export const revealChoice = defineEndpoint({
  ...common,
  method: "put",
  operationId: "API-66",
  path: `${itemPath}/reveal-choice`,
  params,
  summary: "Chọn hoặc hủy xem danh tính",
  body: z.strictObject({ reveal: z.boolean() }),
  response: ok(
    z.object({
      myRevealChoice: z.boolean(),
      revealed: z.boolean(),
      peerIdentity: identity.optional(),
    }),
  ),
  errors: [...common.errors, "CHOICE_WINDOW_CLOSED", "ALIAS_BLOCKED", "ANON_RESTRICTED"],
});
export const connectionDetail = defineEndpoint({
  ...common,
  method: "get",
  operationId: "API-162",
  path: itemPath,
  params,
  summary: "Chi tiết kênh Bảng tin",
  response: ok(
    connection.extend({
      revealed: z.boolean(),
      peerIdentity: identity.optional(),
      serverTime: dateTime,
    }),
  ),
});
const source = z.enum(["FEED", "DROP"]);
export const listContacts = defineEndpoint({
  ...common,
  method: "get",
  operationId: "API-67",
  path: "/api/v1/me/contacts",
  summary: "Danh sách liên hệ đã định danh",
  query: pageQuerySchema.extend({ source: source.optional() }),
  response: ok(paginatedSchema(identity.extend({ source, connectedAt: dateTime }))),
});
export const connectionEndpoints = [
  revealChoice,
  connectionDetail,
  listContacts,
  requestConnection,
  listConnections,
  acceptConnection,
  leaveConnection,
  listMessages,
  sendMessage,
  markConnectionRead,
];
