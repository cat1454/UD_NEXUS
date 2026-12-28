import { ORGANIZER_UNIT_TYPES, pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";
import { unitEvidenceFileSchema } from "@/lib/organizer-units/files";

const lowerUuid = z.uuid().transform((value) => value.toLowerCase());
const unitStatusSchema = z.enum(["PENDING", "NEEDS_INFO", "APPROVED", "REJECTED"]);

export const childUnitItemSchema = z
  .object({
    id: z.uuid(),
    universityId: z.uuid().nullable(),
    name: z.string(),
    unitType: z.enum(ORGANIZER_UNIT_TYPES),
    contactName: z.string(),
    contactEmail: z.email(),
    evidenceUrl: z.string().nullable(),
    evidenceFile: unitEvidenceFileSchema.nullable().meta({
      description: "Tệp minh chứng, Chủ trì cấp trên mở bằng API-225.",
    }),
    logoUrl: z.string().nullable(),
    status: unitStatusSchema,
    reviewNote: z.string().nullable(),
    reviewedAt: z.iso.datetime().nullable(),
    submittedAt: z.iso.datetime(),
    autoApproveAt: z.iso.datetime().nullable().meta({
      description: "Hạn cuối để duyệt; sau mốc này hệ thống tự duyệt. Chỉ có khi hồ sơ đang chờ.",
    }),
  })
  .meta({ id: "ChildOrganizerUnitItem" });

const common = {
  tags: ["Ban Tổ Chức"],
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CONSENT_REQUIRED",
    "FORBIDDEN",
    "NOT_FOUND",
    "UNIT_NOT_APPROVED",
  ] as const,
};

export const listChildUnitsEndpoint = defineEndpoint({
  ...common,
  method: "get",
  path: "/api/v1/organizer/units/{unitId}/child-units",
  operationId: "API-199",
  summary: "Đơn vị trực thuộc và hàng chờ duyệt",
  description:
    "Chủ trì của đơn vị đã duyệt xem hồ sơ các đơn vị trực thuộc trực tiếp (ADR-44). Hồ sơ gửi sớm nhất đứng trước, kèm hạn tự duyệt 15 ngày (ADR-55). Người ngoài đơn vị nhận 404, Cộng tác viên nhận 403.",
  params: z.object({ unitId: lowerUuid }),
  query: pageQuerySchema.extend({ status: unitStatusSchema.optional() }),
  response: {
    status: 200,
    description: "Danh sách đơn vị trực thuộc có phân trang",
    schema: paginatedSchema(childUnitItemSchema),
  },
});

export const reviewChildUnitEndpoint = defineEndpoint({
  ...common,
  method: "patch",
  path: "/api/v1/organizer/units/{unitId}/child-units/{childUnitId}/review",
  operationId: "API-200",
  summary: "Duyệt hồ sơ đơn vị trực thuộc",
  description: [
    "Chủ trì của đơn vị quản lý trực tiếp duyệt, từ chối hoặc yêu cầu bổ sung hồ sơ `PENDING`; lý do bắt buộc. Ghi audit_logs và thông báo trong cùng giao dịch.",
    "Đơn vị ở cấp thấp hơn nữa nhận 403, đơn vị ngoài nhánh nhận 404. Đại diện hoặc thành viên của đơn vị đang duyệt nhận 403.",
    "Đơn vị quản lý đang bị tạm dừng không duyệt được (403). Hồ sơ chờ quá 15 ngày được hệ thống tự duyệt.",
  ].join("\n\n"),
  params: z.object({ unitId: lowerUuid, childUnitId: lowerUuid }),
  body: z.strictObject({
    decision: z.enum(["APPROVE", "REJECT", "NEEDS_INFO"]),
    reason: z.string().trim().min(1).max(2_000),
  }),
  response: { status: 200, description: "Đã ghi quyết định", schema: childUnitItemSchema },
  errors: [...common.errors, "CSRF_INVALID", "CONFLICT"],
});
