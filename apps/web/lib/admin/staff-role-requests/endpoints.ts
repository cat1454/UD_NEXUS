import { pageQuerySchema, paginatedSchema, STAFF_ROLE_REQUEST_STATUSES } from "@ud-nexus/core";
import { z } from "zod";

import { SYSTEM_ROLE_REASON_MAX_LENGTH } from "@/lib/admin/schemas";
import { defineEndpoint } from "@/lib/api/endpoint";

const ADMIN_TAGS = ["Quản trị Đại học Đà Nẵng"] as const;

const staffRoleRequestSchema = z
  .object({
    id: z.uuid(),
    status: z.enum(STAFF_ROLE_REQUEST_STATUSES),
    createdAt: z.iso.datetime(),
    decidedAt: z.iso.datetime().nullable(),
    decisionReason: z.string().nullable(),
    user: z.object({
      id: z.uuid(),
      fullName: z.string(),
      email: z.email(),
      schoolEmail: z.email().nullable(),
      university: z.object({ code: z.string(), name: z.string() }).nullable(),
    }),
  })
  .meta({ id: "StaffRoleRequest" });

export type StaffRoleRequestItem = z.output<typeof staffRoleRequestSchema>;

export const listStaffRoleRequestsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/staff-role-requests",
  operationId: "API-216",
  summary: "Danh sách yêu cầu cấp vai trò Cán bộ, giảng viên",
  description:
    "Mặc định trả yêu cầu đang chờ, cũ nhất trước (A01, N14, ADR-57). Không trả tài khoản đã ẩn danh hóa.",
  tags: ADMIN_TAGS,
  query: pageQuerySchema.extend({
    status: z.enum(STAFF_ROLE_REQUEST_STATUSES).default("PENDING"),
  }),
  response: {
    status: 200,
    description: "Danh sách yêu cầu có phân trang",
    schema: paginatedSchema(staffRoleRequestSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

export const decideStaffRoleRequestEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/admin/staff-role-requests/{requestId}",
  operationId: "API-217",
  summary: "Duyệt hoặc từ chối yêu cầu cấp vai trò Cán bộ, giảng viên",
  description: [
    "Duyệt thì đổi `system_role` sang `STAFF` và ghi `audit_logs` trong cùng giao dịch, có hiệu lực ngay với phiên đang mở. Lý do bắt buộc cho cả hai quyết định; người gửi nhận thông báo kết quả, kèm lý do khi bị từ chối (A01, N14, QT12, ADR-57).",
    "409 khi yêu cầu đã xử lý, tài khoản đang bị khóa, hoặc người gửi còn đội thi, đề tài NCKH đang mở.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  params: z.object({ requestId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: z.strictObject({
    decision: z.enum(["APPROVE", "REJECT"]),
    reason: z
      .string()
      .trim()
      .min(1)
      .max(SYSTEM_ROLE_REASON_MAX_LENGTH)
      .refine((value) => !value.includes("\u0000"), "Lý do không được chứa ký tự NUL."),
  }),
  response: {
    status: 200,
    description: "Yêu cầu sau khi xử lý",
    schema: staffRoleRequestSchema,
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
