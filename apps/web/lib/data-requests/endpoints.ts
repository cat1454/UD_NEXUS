// Hợp đồng API-13, API-14, API-153: yêu cầu trích xuất hoặc xóa dữ liệu cá nhân (U04, QT12, T-045).
import {
  ACCOUNT_DELETION_CONFIRM_TEXT,
  DATA_REQUEST_KINDS,
  DATA_REQUEST_STATUSES,
  isDeletionConfirmed,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Dữ liệu cá nhân"] as const;
const path = "/api/v1/me/data-requests";
const kind = z.enum(DATA_REQUEST_KINDS);
const status = z.enum(DATA_REQUEST_STATUSES);
const AUTH_ERRORS = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED"] as const;

export const createDataRequestEndpoint = defineEndpoint({
  method: "post",
  path,
  operationId: "API-13",
  summary: "Gửi yêu cầu trích xuất hoặc xóa dữ liệu",
  description: [
    "Ghi yêu cầu ở `PENDING` rồi để Worker xử lý. Mỗi người chỉ có một yêu cầu đang mở mỗi loại; gửi thêm nhận `409 DATA_REQUEST_PENDING`.",
    `Với \`DELETE\`, \`confirmText\` phải là \`${ACCOUNT_DELETION_CONFIRM_TEXT}\`. Trưởng nhóm của đội còn thành viên khác, hoặc chủ nhiệm đề tài NCKH chưa đóng, nhận \`409 CONFLICT\`. Xóa xong thì không hoàn tác được: tài khoản và nội dung đã viết được ẩn danh hóa (QT12).`,
  ].join("\n\n"),
  tags: TAGS,
  body: z
    .strictObject({ kind, confirmText: z.string().max(100).optional() })
    .refine((body) => body.kind !== "DELETE" || isDeletionConfirmed(body.confirmText), {
      path: ["confirmText"],
      message: `Gõ đúng cụm từ "${ACCOUNT_DELETION_CONFIRM_TEXT}" để xác nhận xóa tài khoản.`,
    }),
  response: {
    status: 202,
    description: "Đã nhận yêu cầu",
    schema: z.object({
      requestId: z.uuid(),
      kind,
      status: z.literal("PENDING"),
      requestedAt: z.iso.datetime(),
    }),
  },
  errors: [...AUTH_ERRORS, "CSRF_INVALID", "DATA_REQUEST_PENDING", "CONFLICT"],
});

export const getDataRequestEndpoint = defineEndpoint({
  method: "get",
  path: `${path}/{requestId}`,
  operationId: "API-14",
  summary: "Theo dõi và tải bản sao dữ liệu",
  description: [
    "Chỉ chủ yêu cầu xem được; người khác nhận `404 NOT_FOUND`. Khi trích xuất xong, `downloadUrl` là đường dẫn cùng tên miền, có chữ ký, sống tối đa 24 giờ và không quá `exportExpiresAt`. Hết hạn thì gọi lại API này để lấy đường dẫn mới, cho tới khi tệp bị xóa sau 7 ngày.",
    "Mở `downloadUrl` (có `download=true`, `expires`, `signature`) trả tệp JSON đính kèm. Vẫn cần phiên của chủ yêu cầu; đường dẫn hết hạn, sai chữ ký hoặc tệp đã xóa trả `404 NOT_FOUND`.",
  ].join("\n\n"),
  tags: TAGS,
  params: z.object({ requestId: z.uuid() }),
  query: z.object({
    download: z.enum(["true", "false"]).optional(),
    expires: z.coerce.number().int().positive().optional(),
    signature: z.string().max(128).optional(),
  }),
  response: {
    status: 200,
    description: "Trạng thái yêu cầu, hoặc tệp JSON đính kèm khi `download=true`",
    content: {
      "application/json": {
        schema: z.object({
          requestId: z.uuid(),
          kind,
          status,
          createdAt: z.iso.datetime(),
          processedAt: z.iso.datetime().nullable(),
          exportExpiresAt: z.iso.datetime().nullable(),
          downloadUrl: z.string().nullable(),
          rejectReason: z.string().nullable(),
        }),
      },
      "application/octet-stream": { schema: { type: "string", format: "binary" } },
    },
  },
  errors: [...AUTH_ERRORS, "NOT_FOUND"],
});

export const listDataRequestsEndpoint = defineEndpoint({
  method: "get",
  path,
  operationId: "API-153",
  summary: "Danh sách yêu cầu dữ liệu cá nhân của tôi",
  description: "Chỉ trả yêu cầu của chính người gọi, mới nhất trước (SC-07).",
  tags: TAGS,
  query: pageQuerySchema.extend({ kind: kind.optional() }),
  response: {
    status: 200,
    description: "Danh sách yêu cầu",
    schema: paginatedSchema(
      z.object({
        requestId: z.uuid(),
        kind,
        status,
        requestedAt: z.iso.datetime(),
        processedAt: z.iso.datetime().nullable(),
        exportExpiresAt: z.iso.datetime().nullable(),
      }),
    ),
  },
  errors: AUTH_ERRORS,
});
