import { ORGANIZER_UNIT_TYPES, pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const ADMIN_TAGS = ["Quản trị Đại học Đà Nẵng"] as const;
const UNIT_STATUSES = ["PENDING", "NEEDS_INFO", "APPROVED", "REJECTED"] as const;

export const adminOrganizerUnitItemSchema = z
  .object({
    id: z.uuid(),
    universityId: z.uuid().nullable(),
    parentUnit: z.object({ id: z.uuid(), name: z.string() }).nullable(),
    university: z.object({ id: z.uuid().nullable(), code: z.string(), name: z.string() }),
    name: z.string(),
    unitType: z.enum(ORGANIZER_UNIT_TYPES),
    contactName: z.string(),
    contactEmail: z.string(),
    evidenceUrl: z.string().nullable(),
    status: z.enum(UNIT_STATUSES),
    reviewNote: z.string().nullable(),
    reviewedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    submittedAt: z.iso.datetime(),
  })
  .meta({ id: "AdminOrganizerUnitItem" });

export const listAdminOrganizerUnitsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/organizer-units",
  operationId: "API-118",
  summary: "Danh sách đơn vị tổ chức cần thẩm định",
  description: [
    "Tra cứu hồ sơ đơn vị tổ chức cùng thông tin liên hệ và minh chứng cần cho thẩm định (QT2, QT12).",
    "Chỉ dành cho Quản trị viên Đại học Đà Nẵng (`system_role = ADMIN`). Khi không gửi `status`, trả mọi trạng thái. Sắp xếp `createdAt DESC, id DESC`.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  query: pageQuerySchema.extend({
    status: z
      .enum(UNIT_STATUSES)
      .optional()
      .meta({ description: "Lọc theo trạng thái thẩm định." }),
    universityId: z
      .uuid()
      .optional()
      .meta({ description: "Lọc theo trường thành viên Đại học Đà Nẵng." }),
  }),
  response: {
    status: 200,
    description: "Danh sách đơn vị tổ chức có phân trang",
    schema: paginatedSchema(adminOrganizerUnitItemSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

export const reviewAdminOrganizerUnitEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/admin/organizer-units/{unitId}/review",
  operationId: "API-119",
  summary: "Thẩm định hồ sơ đơn vị tổ chức",
  description: [
    "Admin chỉ quyết định với hồ sơ `PENDING`; quyết định cập nhật trạng thái, ghi audit và phát sự kiện thông báo trong một transaction (QT2, QT12).",
    "Đơn vị có cấp trên hoạt động do Chủ trì của cấp trên trực tiếp duyệt (API-200). Quản trị chỉ duyệt được khi hồ sơ chờ quá 7 ngày kể từ lần gửi gần nhất, sớm hơn nhận 409 (ADR-44).",
    "Người duyệt là đại diện hoặc thành viên còn hiệu lực của đơn vị nhận 403 (ADR-44).",
    "`reason` bắt buộc cho mọi quyết định. Thông báo gửi tới contact của hồ sơ và mọi thành viên đơn vị còn hiệu lực. `REJECTED` là trạng thái cuối; chỉ hồ sơ `NEEDS_INFO` được bổ sung và nộp lại theo API-78.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  params: z.object({ unitId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: z
    .object({
      decision: z.enum(["APPROVE", "REJECT", "NEEDS_INFO"]),
      reason: z.string().trim().min(1).max(2_000).meta({
        description: "Lý do thẩm định, bắt buộc với mọi quyết định.",
      }),
    })
    .strict(),
  response: {
    status: 200,
    description: "Đã cập nhật trạng thái thẩm định",
    schema: adminOrganizerUnitItemSchema,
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

export const attachParentUnitEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/admin/organizer-units/{unitId}/parent",
  operationId: "API-198",
  summary: "Gắn đơn vị quản lý trực tiếp lần đầu",
  description: [
    "Chỉ dành cho Quản trị viên ĐHĐN, dùng cho đơn vị chưa có cấp trên. Đơn vị đã có cấp trên nhận 409; chuyển sang đơn vị quản lý khác để sau demo (ADR-44).",
    "Chặn vòng lặp, cấp trên chưa duyệt, khác nhánh hoặc khác trường. Ghi audit_logs trong cùng giao dịch.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  params: z.object({ unitId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: z.strictObject({ parentUnitId: z.uuid().transform((value) => value.toLowerCase()) }),
  response: {
    status: 200,
    description: "Đơn vị đã gắn cấp trên",
    schema: adminOrganizerUnitItemSchema,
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
