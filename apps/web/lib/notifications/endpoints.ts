// Hợp đồng OpenAPI + Zod cho Trung tâm thông báo và tùy chọn kênh nhận (U12, N12, T-044):
// API-73 GET /api/v1/notifications, API-74 POST /api/v1/notifications/read,
// API-75 GET | PUT /api/v1/me/notification-preferences,
// API-76 POST | DELETE /api/v1/me/push-subscriptions (T-085).
import {
  MAX_PUSH_SUBSCRIPTIONS_PER_USER,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENT_GROUPS,
  paginatedSchema,
  pageQuerySchema,
  pushEndpointSchema,
  pushKeysSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Thông báo"] as const;
const AUTH_ERRORS = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED"] as const;
/** Số thông báo đánh dấu đã đọc trong một lần gọi; muốn đọc hết thì dùng `all`. */
export const MARK_READ_MAX_IDS = 100;

type JsonSchema = Record<string, unknown>;

const booleanFromQuery = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((value) => value === true || value === "true")
  .meta({
    description: "`true` chỉ trả thông báo chưa đọc.",
    example: false,
    override: ({ jsonSchema }: { jsonSchema: JsonSchema }) => {
      delete jsonSchema.anyOf;
      Object.assign(jsonSchema, { type: "boolean" });
    },
  });

export const notificationItemSchema = z.object({
  id: z.uuid(),
  type: z.string().meta({ description: "Loại thông báo.", example: "DROP_REMINDER_15M" }),
  title: z.string(),
  body: z.string().nullable(),
  link: z
    .string()
    .nullable()
    .meta({ description: "Đường dẫn nội bộ trong ứng dụng.", example: "/drop" }),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const listNotificationsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/notifications",
  operationId: "API-73",
  summary: "Trung tâm thông báo",
  description: [
    "Danh sách thông báo trong ứng dụng (kênh `IN_APP`) của chính người gọi, mới nhất trước.",
    "`unreadCount` là tổng số chưa đọc, không phụ thuộc `unreadOnly` hay trang.",
  ].join("\n\n"),
  tags: TAGS,
  query: pageQuerySchema.extend({ unreadOnly: booleanFromQuery.optional() }),
  response: {
    status: 200,
    description: "Trang thông báo và số chưa đọc",
    schema: paginatedSchema(notificationItemSchema).extend({
      unreadCount: z.number().int().min(0),
    }),
  },
  errors: AUTH_ERRORS,
});

export const markNotificationsReadEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/notifications/read",
  operationId: "API-74",
  summary: "Đánh dấu thông báo đã đọc",
  description: [
    `Gửi đúng một trong hai: \`ids\` (tối đa ${MARK_READ_MAX_IDS} mã) hoặc \`all: true\`.`,
    "Chỉ tác động lên thông báo của người gọi; mã của người khác hoặc không tồn tại bị bỏ qua, vẫn trả `204`. Gọi lặp lại an toàn.",
  ].join("\n\n"),
  tags: TAGS,
  body: z
    .strictObject({
      ids: z
        .array(z.uuid())
        .min(1)
        .max(MARK_READ_MAX_IDS)
        .optional()
        .meta({ description: "Mã các thông báo cần đánh dấu." }),
      all: z
        .literal(true)
        .optional()
        .meta({ description: "`true` để đánh dấu mọi thông báo chưa đọc." }),
    })
    .refine((body) => (body.ids !== undefined) !== (body.all === true), {
      message: "Gửi đúng một trong hai trường: ids hoặc all=true.",
    }),
  response: { status: 204, description: "Đã đánh dấu (hoặc không có gì để đánh dấu)" },
  errors: [...AUTH_ERRORS, "CSRF_INVALID"],
});

const channelEnum = z.enum(NOTIFICATION_CHANNELS);

export const preferenceItemSchema = z.object({
  eventGroup: z.enum(NOTIFICATION_EVENT_GROUPS),
  channels: z.array(channelEnum).meta({
    description: "Kênh đang bật của nhóm này. `IN_APP` luôn có mặt.",
    example: ["IN_APP", "EMAIL"],
  }),
});

const preferencesResponseSchema = z.object({ preferences: z.array(preferenceItemSchema) });

const VISIBILITY =
  "Sinh viên mặc định có 4 nhóm trọng yếu (`DROP_REMINDER`, `REVEAL_ACCEPTED`, `DEADLINE`, `RESULTS`). Vai trò hệ thống khác và sinh viên có quyền BTC, Giám khảo hoặc Cố vấn còn hiệu lực được chỉnh thêm ROLE_EVENTS. Khi mất quyền cuối cùng, GET ẩn nhóm này và PUT từ chối nhóm này (400). Sinh viên chỉ nhận email ROLE_EVENTS cho sự kiện của đúng đơn vị BTC còn quyền nếu bật email. IN_APP luôn bật.";

export const getNotificationPreferencesEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/me/notification-preferences",
  operationId: "API-75-GET",
  summary: "Xem tùy chọn kênh nhận thông báo",
  description: [
    VISIBILITY,
    "Nhóm chưa từng lưu dùng mặc định `IN_APP` và `EMAIL`. `WEB_PUSH` và `ZALO` mặc định tắt.",
  ].join("\n\n"),
  tags: TAGS,
  response: {
    status: 200,
    description: "Kênh đang bật theo từng nhóm sự kiện",
    schema: preferencesResponseSchema,
  },
  errors: AUTH_ERRORS,
});

export const updateNotificationPreferencesEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/me/notification-preferences",
  operationId: "API-75-PUT",
  summary: "Cập nhật tùy chọn kênh nhận thông báo",
  description: [
    VISIBILITY,
    "Mỗi phần tử thay toàn bộ kênh của nhóm đó; nhóm không gửi lên giữ nguyên. `IN_APP` luôn bật dù không có trong `channels`. Nhóm ngoài danh sách người gọi được chọn trả `400 VALIDATION_ERROR`.",
    "`WEB_PUSH` chỉ gửi tới thiết bị đã đăng ký qua API-76. Gửi được Web Push thì không gửi thêm email; không có thiết bị hoặc gửi lỗi thì dùng email nếu kênh `EMAIL` đang bật. `ZALO` được lưu nhưng hệ thống chưa gửi qua kênh này.",
  ].join("\n\n"),
  tags: TAGS,
  body: z.strictObject({
    preferences: z
      .array(
        z.strictObject({
          eventGroup: z.enum(NOTIFICATION_EVENT_GROUPS),
          channels: z.array(channelEnum).max(NOTIFICATION_CHANNELS.length),
        }),
      )
      .min(1)
      .max(NOTIFICATION_EVENT_GROUPS.length)
      .refine(
        (items) => new Set(items.map((item) => item.eventGroup)).size === items.length,
        "Mỗi nhóm sự kiện chỉ xuất hiện một lần.",
      ),
  }),
  response: {
    status: 200,
    description: "Kênh đang bật theo từng nhóm sự kiện sau khi cập nhật",
    schema: preferencesResponseSchema,
  },
  errors: [...AUTH_ERRORS, "CSRF_INVALID"],
});

export const createPushSubscriptionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/me/push-subscriptions",
  operationId: "API-76-POST",
  summary: "Đăng ký nhận Web Push trên thiết bị này",
  description: [
    "Gửi kết quả `PushSubscription.toJSON()` của trình duyệt. Đăng ký lại cùng `endpoint` thì cập nhật khóa. Trên iOS chỉ có khi đã cài PWA (iOS 16.4 trở lên).",
    `Mỗi người giữ tối đa ${MAX_PUSH_SUBSCRIPTIONS_PER_USER} thiết bị; vượt quá thì bỏ thiết bị lâu không cập nhật nhất. Trình duyệt đổi tài khoản thì đăng ký chuyển sang tài khoản mới; \`endpoint\` của người khác với khóa không khớp trả \`409 CONFLICT\`.`,
    "Thiết bị chỉ nhận thông báo của nhóm sự kiện đã bật kênh `WEB_PUSH` ở API-75.",
  ].join("\n\n"),
  tags: TAGS,
  body: z.strictObject({
    endpoint: pushEndpointSchema,
    keys: pushKeysSchema,
    // Có trong PushSubscription.toJSON(); hệ thống không dùng.
    expirationTime: z.number().nullable().optional(),
  }),
  response: {
    status: 201,
    description: "Đã đăng ký thiết bị",
    schema: z.object({ id: z.uuid() }),
  },
  errors: [...AUTH_ERRORS, "CSRF_INVALID", "CONFLICT"],
});

export const deletePushSubscriptionEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/me/push-subscriptions",
  operationId: "API-76-DELETE",
  summary: "Hủy nhận Web Push trên thiết bị này",
  description:
    "Chỉ xóa đăng ký của người gọi. `endpoint` không tồn tại hoặc của người khác vẫn trả `204`, không lộ là có tồn tại.",
  tags: TAGS,
  body: z.strictObject({ endpoint: pushEndpointSchema }),
  response: { status: 204, description: "Đã hủy (hoặc không có gì để hủy)" },
  errors: [...AUTH_ERRORS, "CSRF_INVALID"],
});
