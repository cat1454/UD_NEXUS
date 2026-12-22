import { pageQuerySchema, paginatedSchema, SYSTEM_ROLES } from "@ud-nexus/core";
import { z } from "zod";

import { SYSTEM_ROLE_REASON_MAX_LENGTH } from "@/lib/admin/schemas";
import { defineEndpoint } from "@/lib/api/endpoint";

const ADMIN_TAGS = ["Quản trị Đại học Đà Nẵng"] as const;

export const systemRoleAccountSchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    email: z.email(),
    systemRole: z.enum(SYSTEM_ROLES),
    accountStatus: z.string(),
    university: z.object({ code: z.string(), name: z.string() }).nullable(),
  })
  .meta({ id: "SystemRoleAccount" });

export const listSystemRolesEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/system-roles",
  operationId: "API-182-GET",
  summary: "Danh sách tài khoản theo vai trò hệ thống",
  description: [
    "Tìm theo họ tên hoặc email, lọc theo vai trò hệ thống, có phân trang (A01, N14). Không trả tài khoản đã ẩn danh hóa.",
    "Chỉ dành cho Quản trị viên Đại học Đà Nẵng (`system_role = ADMIN`).",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  query: pageQuerySchema.extend({
    systemRole: z.enum(SYSTEM_ROLES).optional(),
    keyword: z.string().trim().min(1).max(100).optional().meta({
      description: "Tìm trong họ tên hoặc email.",
    }),
  }),
  response: {
    status: 200,
    description: "Danh sách tài khoản có phân trang",
    schema: paginatedSchema(systemRoleAccountSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

export const updateSystemRoleEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/admin/system-roles/{userId}",
  operationId: "API-182-PATCH",
  summary: "Cấp hoặc thu hồi vai trò hệ thống",
  description: [
    "Quản trị viên Đại học Đà Nẵng đổi `system_role` của tài khoản khác; bắt buộc lý do và ghi `audit_logs` trong cùng giao dịch (A01, N14, QT12). Có hiệu lực ngay với phiên đang mở.",
    "Không tự đổi quyền của mình (403). Vai trò của người gọi được kiểm lại sau khi khóa, nên hai Quản trị viên gỡ quyền của nhau cùng lúc vẫn còn ít nhất một người.",
    "409 khi vai trò không đổi, khi cấp quyền cho tài khoản đang bị khóa, hoặc khi tài khoản còn đội thi, đề tài NCKH gắn với vai trò cũ.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  params: z.object({ userId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: z.strictObject({
    systemRole: z.enum(SYSTEM_ROLES),
    reason: z
      .string()
      .trim()
      .min(1)
      .max(SYSTEM_ROLE_REASON_MAX_LENGTH)
      .refine((value) => !value.includes("\u0000"), "Lý do không được chứa ký tự NUL."),
  }),
  response: {
    status: 200,
    description: "Tài khoản sau khi đổi vai trò",
    schema: systemRoleAccountSchema,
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
