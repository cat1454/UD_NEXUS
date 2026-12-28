import {
  ORGANIZER_UNIT_TYPES,
  UNIT_SUSPENSION_REASON_MAX_LENGTH,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { grantUnitSchema, unitLeadSchema } from "@/lib/admin/schemas";
import { defineEndpoint } from "@/lib/api/endpoint";
import { unitEvidenceFileSchema } from "@/lib/organizer-units/files";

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
    evidenceFile: unitEvidenceFileSchema.nullable(),
    logoUrl: z.string().nullable(),
    status: z.enum(UNIT_STATUSES),
    reviewNote: z.string().nullable(),
    reviewedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    submittedAt: z.iso.datetime(),
    autoApproveAt: z.iso.datetime().nullable().meta({
      description:
        "Hạn cuối của cấp trên, sau mốc này hệ thống tự duyệt. `null` khi hồ sơ không chờ, chưa có cấp trên hoặc cấp trên đang tạm dừng.",
    }),
    suspendedAt: z.iso.datetime().nullable().meta({ description: "`null`: đang hoạt động." }),
    suspendedReason: z.string().nullable(),
    hasLead: z.boolean().meta({ description: "Đơn vị đang có Chủ trì còn hiệu lực." }),
    leadInvitation: z
      .object({
        email: z.string(),
        status: z.enum(["PENDING", "ACCEPTED", "EXPIRED", "REVOKED"]),
        expiresAt: z.iso.datetime(),
      })
      .nullable()
      .meta({ description: "Lời mời Chủ trì gần nhất, chỉ có khi đơn vị chưa có Chủ trì." }),
  })
  .meta({ id: "AdminOrganizerUnitItem" });

export const listAdminOrganizerUnitsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/organizer-units",
  operationId: "API-118",
  summary: "Danh sách đơn vị tổ chức",
  description: [
    "Tra cứu đơn vị tổ chức, hạn tự duyệt và lời mời Chủ trì (QT2, QT12, ADR-55). Quản trị chỉ theo dõi; cấp trên trực tiếp duyệt hồ sơ (API-200).",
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

const unitIdParams = z.object({ unitId: z.uuid().transform((value) => value.toLowerCase()) });

const INVITE_LEAD_ERRORS = [
  "UNAUTHENTICATED",
  "CSRF_INVALID",
  "ACCOUNT_SUSPENDED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "SERVICE_NOT_READY",
] as const;

export const grantOrganizerUnitEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/admin/organizer-units",
  operationId: "API-205",
  summary: "Cấp đơn vị tổ chức cấp ĐHĐN",
  description: [
    "Quản trị viên ĐHĐN cấp Đoàn Thanh niên ĐHĐN, Hội Sinh viên ĐHĐN hoặc Ban/Đơn vị tương đương (A01, ADR-55). Đơn vị `APPROVED` ngay, không qua đăng ký và duyệt.",
    "Đơn vị, lời mời Chủ trì và nhật ký ghi trong cùng giao dịch. Người nhận đăng nhập đúng email rồi nhận lời mời (API-81, API-204) thì thành Chủ trì và người đại diện.",
    "Trùng tên, hoặc đã có Đoàn hay Hội cấp ĐHĐN nhận 409.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  body: grantUnitSchema,
  response: {
    status: 201,
    description: "Đơn vị đã cấp, lời mời Chủ trì đang chờ gửi",
    schema: adminOrganizerUnitItemSchema,
  },
  errors: INVITE_LEAD_ERRORS,
});

export const inviteUnitLeadEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/admin/organizer-units/{unitId}/lead-invitation",
  operationId: "API-206",
  summary: "Gửi lại hoặc đổi lời mời Chủ trì",
  description: [
    "Quản trị viên ĐHĐN gửi lại lời mời, hoặc mời người khác khi nhập sai email. Lời mời cũ hết hiệu lực trong cùng giao dịch.",
    "Chỉ dùng khi đơn vị `APPROVED` chưa có Chủ trì; có rồi nhận 409. Gửi lại cùng email trong vòng 60 giây nhận 409.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  params: unitIdParams,
  body: unitLeadSchema,
  response: {
    status: 201,
    description: "Đã tạo lời mời mới",
    schema: adminOrganizerUnitItemSchema,
  },
  errors: INVITE_LEAD_ERRORS,
});

export const suspendOrganizerUnitEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/admin/organizer-units/{unitId}/suspension",
  operationId: "API-207",
  summary: "Tạm dừng hoặc mở lại đơn vị tổ chức",
  description: [
    "Quản trị viên ĐHĐN tạm dừng hoặc mở lại đơn vị `APPROVED`, bắt buộc có lý do (A01, ADR-55). Không đổi `status`. Nhật ký và thông báo cho thành viên ghi trong cùng giao dịch.",
    "Đơn vị tạm dừng không tạo, phát hành cuộc thi, không mời thành viên, không duyệt cấp dưới (403) và không có trong danh sách chọn cấp trên. Cuộc thi đã phát hành vẫn chạy.",
    "Khi mở lại, hồ sơ cấp dưới đang chờ được tính lại hạn duyệt từ đầu. Đơn vị chưa duyệt hoặc đã ở trạng thái đó nhận 409.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  params: unitIdParams,
  body: z.strictObject({
    suspended: z.boolean().meta({ description: "`true`: tạm dừng; `false`: mở lại." }),
    reason: z.string().trim().min(1).max(UNIT_SUSPENSION_REASON_MAX_LENGTH),
  }),
  response: {
    status: 200,
    description: "Đơn vị sau khi tạm dừng hoặc mở lại",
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
    "Chặn vòng lặp, cấp trên chưa duyệt hoặc đang tạm dừng, khác nhánh hoặc khác trường. Hồ sơ đang chờ được tính 15 ngày từ lúc gắn. Ghi audit_logs trong cùng giao dịch.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  params: unitIdParams,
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
