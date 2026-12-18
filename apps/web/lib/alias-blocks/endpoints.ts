import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const contextType = z.enum(["FEED_POST", "DROP_ROOM", "FEED_CONNECTION", "SAVED_CONNECTION"]);
const blockParams = z.object({ blockId: z.uuid() });
const blockSchema = z.object({
  blockId: z.uuid(),
  contextType,
  contextId: z.uuid(),
  alias: z.string(),
  createdAt: z.iso.datetime(),
});

export const createAliasBlockEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/alias-blocks",
  operationId: "API-70-post",
  summary: "Chặn bí danh",
  tags: ["Kiểm duyệt"],
  description:
    "Chỉ chặn bí danh hiển thị trong ngữ cảnh mà người gọi có quyền truy cập. Block trùng cặp trả 409 CONFLICT.",
  body: z.strictObject({
    contextType,
    contextId: z.uuid(),
    alias: z.string().trim().min(1).max(40),
  }),
  response: {
    status: 201,
    description: "Đã chặn bí danh",
    schema: z.object({ blockId: z.uuid() }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
  ],
});

export const deleteAliasBlockEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/alias-blocks/{blockId}",
  operationId: "API-70-delete",
  summary: "Bỏ chặn bí danh",
  tags: ["Kiểm duyệt"],
  params: blockParams,
  response: { status: 204, description: "Đã bỏ chặn", schema: z.null() },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});

export const listAliasBlocksEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/alias-blocks",
  operationId: "API-150",
  summary: "Danh sách bí danh đang chặn",
  tags: ["Kiểm duyệt"],
  description:
    "Chỉ liệt kê các block do tài khoản gọi tạo; không trả blocked_user_id hay danh tính thật.",
  query: pageQuerySchema,
  response: {
    status: 200,
    description: "Danh sách block do người gọi sở hữu",
    schema: paginatedSchema(blockSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});
