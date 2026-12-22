// Hợp đồng API-127, API-128: tra cứu nhật ký kiểm toán và kiểm tra chuỗi băm (A04, QT9, QT12, T-028).
import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const ADMIN_AUDIT_TAGS = ["Quản trị Đại học Đà Nẵng"] as const;

/** Mã hành động/loại đối tượng viết HOA_GẠCH_DƯỚI như khi ghi (`EMAIL_DOMAIN_CREATED`). */
const AUDIT_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;
const AUDIT_CODE_MESSAGE = "Chỉ gồm chữ in hoa, chữ số và dấu gạch dưới, bắt đầu bằng chữ cái.";

const rangeBoundary = (description: string) =>
  z.iso
    .datetime({ offset: true })
    .optional()
    .meta({ description, example: "2026-12-16T00:00:00+07:00" });

const timeRange = {
  from: rangeBoundary("Mốc bắt đầu (bao gồm), ISO-8601 có múi giờ, so với `createdAt`."),
  to: rangeBoundary("Mốc kết thúc (bao gồm), ISO-8601 có múi giờ, so với `createdAt`."),
};

function isOrderedRange(query: { readonly from?: string; readonly to?: string }): boolean {
  return (
    query.from === undefined ||
    query.to === undefined ||
    Date.parse(query.from) <= Date.parse(query.to)
  );
}

const ORDERED_RANGE_ISSUE = {
  message: "`to` phải bằng hoặc sau `from`.",
  path: ["to"],
};

export const auditLogItemSchema = z
  .object({
    id: z.string().regex(/^\d+$/).meta({
      description: "Mã bản ghi (BIGSERIAL, trả dạng chuỗi để không mất chính xác).",
      example: "42",
    }),
    actorId: z.uuid().nullable(),
    actorRole: z.string().nullable().meta({ example: "ADMIN" }),
    action: z.string().meta({ example: "EMAIL_DOMAIN_CREATED" }),
    targetType: z.string().nullable().meta({ example: "EMAIL_DOMAIN" }),
    targetId: z.uuid().nullable(),
    reason: z.string().nullable(),
    beforeData: z.unknown().meta({
      description: "Bản chụp tối thiểu hóa trước thay đổi (QT12); `null` khi tạo mới.",
    }),
    afterData: z.unknown().meta({
      description: "Bản chụp tối thiểu hóa sau thay đổi (QT12).",
    }),
    ipAddress: z.string().nullable(),
    correlationId: z.uuid().nullable(),
    createdAt: z.string().meta({ format: "date-time" }),
    prevHash: z.string().length(64).meta({ description: "row_hash của bản ghi liền trước." }),
    rowHash: z
      .string()
      .length(64)
      .meta({ description: "SHA-256(prevHash || nội dung chuẩn hóa)." }),
  })
  .meta({ id: "AuditLogItem" });

export const listAdminAuditLogsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/audit-logs",
  operationId: "API-127",
  summary: "Tra cứu nhật ký kiểm toán",
  description: [
    "Chỉ đọc; không có API sửa hay xóa nhật ký (A04, QT9, QT12). Sắp theo mã bản ghi giảm dần (mới nhất trước).",
    "Chỉ dành cho Quản trị viên Đại học Đà Nẵng (`system_role = ADMIN`).",
  ].join("\n\n"),
  tags: ADMIN_AUDIT_TAGS,
  query: pageQuerySchema
    .extend({
      actorId: z.uuid().optional().meta({ description: "Lọc theo người thực hiện." }),
      action: z
        .string()
        .trim()
        .min(1)
        .max(40)
        .regex(AUDIT_CODE_PATTERN, AUDIT_CODE_MESSAGE)
        .optional()
        .meta({
          description: "Lọc đúng mã hành động.",
          example: "EMAIL_DOMAIN_CREATED",
        }),
      targetType: z
        .string()
        .trim()
        .min(1)
        .max(30)
        .regex(AUDIT_CODE_PATTERN, AUDIT_CODE_MESSAGE)
        .optional()
        .meta({ description: "Lọc đúng loại đối tượng.", example: "EMAIL_DOMAIN" }),
      ...timeRange,
    })
    .refine(isOrderedRange, ORDERED_RANGE_ISSUE),
  response: {
    status: 200,
    description: "Danh sách bản ghi kiểm toán có phân trang",
    schema: paginatedSchema(auditLogItemSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

export const auditLogIntegritySchema = z
  .object({
    valid: z.boolean(),
    checkedCount: z.number().int().min(0).meta({
      description: "Số bản ghi đã kiểm, gồm cả bản ghi hỏng đầu tiên nếu có.",
    }),
    firstBrokenId: z.string().regex(/^\d+$/).nullable().meta({
      description: "Mã bản ghi hỏng đầu tiên theo thứ tự chuỗi; `null` khi hợp lệ.",
    }),
  })
  .meta({ id: "AuditLogIntegrity" });

export const verifyAdminAuditLogIntegrityEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/audit-logs/integrity",
  operationId: "API-128",
  summary: "Kiểm tra toàn vẹn chuỗi băm nhật ký",
  description: [
    "Duyệt các bản ghi có `createdAt` trong khoảng theo thứ tự chuỗi; mỗi bản ghi phải có `prevHash` bằng `rowHash` của bản ghi liền trước trong toàn bảng (bản ghi đầu tiên so với 64 số 0) và `rowHash` tính lại khớp nội dung (A04, QT12).",
    "Bỏ trống `from`/`to` để kiểm toàn bộ. Kết quả chỉ chứng minh các bản ghi trong khoảng và liên kết trực tiếp của chúng; không phát hiện việc cắt đuôi chuỗi nếu không có mốc đối chiếu bên ngoài.",
    "Chỉ dành cho Quản trị viên Đại học Đà Nẵng (`system_role = ADMIN`).",
  ].join("\n\n"),
  tags: ADMIN_AUDIT_TAGS,
  query: z.object(timeRange).refine(isOrderedRange, ORDERED_RANGE_ISSUE),
  response: {
    status: 200,
    description: "Kết quả kiểm tra chuỗi băm",
    schema: auditLogIntegritySchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});
