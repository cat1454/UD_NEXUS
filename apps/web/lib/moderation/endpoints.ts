import { pageQuerySchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const ADMIN_TAGS = ["Quản trị Đại học Đà Nẵng"] as const;
const reportStatuses = ["OPEN", "AUTO_HIDDEN", "RESOLVED_VIOLATION", "RESOLVED_DISMISSED"] as const;
const targetTypes = [
  "FEED_POST",
  "FEED_COMMENT",
  "DROP_MESSAGE",
  "SAVED_CONNECTION_MESSAGE",
  "FEED_CONNECTION_MESSAGE",
] as const;
const sanctionLevels = ["WARNING", "ANON_RESTRICT_7D", "ACCOUNT_LOCK"] as const;

export const moderationReportItemSchema = z.object({
  reportId: z.uuid(),
  targetType: z.enum(targetTypes),
  targetId: z.uuid(),
  status: z.enum(reportStatuses),
  createdAt: z.iso.datetime(),
  reportCount: z.number().int().positive(),
  reasons: z.array(z.object({ code: z.string(), detail: z.string().nullable() })),
  evidenceSnapshot: z.record(z.string(), z.unknown()),
  priorSanctionsSummary: z.object({
    WARNING: z.number().int().nonnegative(),
    ANON_RESTRICT_7D: z.number().int().nonnegative(),
    ACCOUNT_LOCK: z.number().int().nonnegative(),
  }),
});

export const listModerationReportsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/moderation/reports",
  operationId: "API-123",
  summary: "Hàng đợi kiểm duyệt",
  description:
    "Chỉ Quản trị viên Đại học Đà Nẵng. Mỗi mục đại diện cho một nội dung có báo cáo đang mở; chỉ trả snapshot và bí danh, không trả danh tính thật.",
  tags: ADMIN_TAGS,
  query: pageQuerySchema.extend({
    status: z.enum(reportStatuses).optional(),
    targetType: z.enum(targetTypes).optional(),
  }),
  response: {
    status: 200,
    description: "Hàng đợi kiểm duyệt có phân trang",
    schema: z.object({
      data: z.array(moderationReportItemSchema),
      meta: z.object({
        page: z.number(),
        size: z.number(),
        total: z.number(),
        totalPages: z.number(),
      }),
    }),
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "FORBIDDEN", "VALIDATION_ERROR"],
});

export const resolveModerationReportEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/moderation/reports/{reportId}/resolve",
  operationId: "API-125",
  summary: "Kết luận báo cáo và áp dụng chế tài",
  description: [
    "Kết luận toàn bộ báo cáo đang mở của cùng nội dung trong một giao dịch.",
    "Với VIOLATION, sanctionLevel phải đúng bậc kế tiếp theo lịch sử chế tài chưa được chấp nhận khiếu nại; sau ACCOUNT_LOCK tiếp tục dùng ACCOUNT_LOCK.",
    "Chỉ dành cho Quản trị viên Đại học Đà Nẵng.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  params: z.object({ reportId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: z
    .strictObject({
      verdict: z.enum(["VIOLATION", "DISMISS"]),
      sanctionLevel: z.enum(sanctionLevels).optional(),
      note: z
        .string()
        .trim()
        .min(1)
        .max(2000)
        .refine((value) => !value.includes("\u0000"))
        .optional(),
    })
    .refine(
      (body) => {
        if (body.verdict === "VIOLATION")
          return body.sanctionLevel !== undefined && body.note !== undefined;
        return body.sanctionLevel === undefined;
      },
      {
        message: "VIOLATION requires note and sanctionLevel; DISMISS must omit sanctionLevel.",
        path: ["verdict"],
      },
    ),
  response: {
    status: 200,
    description: "Kết luận và cập nhật chế tài",
    schema: z.object({
      reportId: z.uuid(),
      resolvedReportCount: z.number().int().positive(),
      verdict: z.enum(["VIOLATION", "DISMISS"]),
      sanctionLevel: z.enum(sanctionLevels).nullable(),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "VALIDATION_ERROR",
    "NOT_FOUND",
    "CONFLICT",
  ],
});

export const listModerationAppealsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/moderation/appeals",
  operationId: "API-126-GET",
  summary: "Danh sách khiếu nại kiểm duyệt",
  description:
    "Chỉ dành cho Quản trị viên Đại học Đà Nẵng. Mặc định sắp xếp mới nhất trước và phân trang.",
  tags: ADMIN_TAGS,
  query: pageQuerySchema.extend({ status: z.enum(["PENDING", "ACCEPTED", "REJECTED"]).optional() }),
  response: {
    status: 200,
    description: "Danh sách khiếu nại có phân trang",
    schema: z.object({
      data: z.array(
        z.object({
          appealId: z.uuid(),
          status: z.enum(["PENDING", "ACCEPTED", "REJECTED"]),
          statement: z.string(),
          createdAt: z.iso.datetime(),
          sanctionLevel: z.enum(sanctionLevels),
          sanctionEndsAt: z.iso.datetime().nullable(),
        }),
      ),
      meta: z.object({
        page: z.number(),
        size: z.number(),
        total: z.number(),
        totalPages: z.number(),
      }),
    }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "VALIDATION_ERROR"],
});

export const decideModerationAppealEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/moderation/appeals/{appealId}",
  operationId: "API-126-PATCH",
  summary: "Giải quyết khiếu nại",
  description:
    "Chỉ dành cho Quản trị viên Đại học Đà Nẵng. ACCEPT thu hồi chế tài và tính lại trạng thái tài khoản trong cùng giao dịch; gửi kèm `restoreContent: true` thì nội dung đã gỡ hiện lại, trừ nội dung do chính tác giả xóa. Người khiếu nại được báo kết quả.",
  tags: ADMIN_TAGS,
  params: z.object({ appealId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: z.strictObject({
    decision: z.enum(["ACCEPT", "REJECT"]),
    restoreContent: z.boolean().optional().meta({ description: "Chỉ có tác dụng khi ACCEPT." }),
    note: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .refine((value) => !value.includes("\u0000")),
  }),
  response: {
    status: 200,
    description: "Kết quả xử lý khiếu nại",
    schema: z.object({
      appealId: z.uuid(),
      status: z.enum(["ACCEPTED", "REJECTED"]),
      accountStatus: z.enum(["ACTIVE", "ANON_RESTRICTED", "SUSPENDED"]),
      contentRestored: z.boolean(),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "VALIDATION_ERROR",
    "NOT_FOUND",
    "CONFLICT",
  ],
});
