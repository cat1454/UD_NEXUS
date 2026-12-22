import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const identityRevealBodySchema = z.strictObject({
  reason: z
    .string()
    .trim()
    .min(1)
    .max(2_000)
    .refine((value) => !value.includes("\u0000"), "Lý do không được chứa ký tự NUL."),
});

export const revealModerationIdentityEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/moderation/reports/{reportId}/identity-reveal",
  operationId: "API-124",
  summary: "Xem danh tính thật phục vụ kiểm duyệt",
  description:
    "Chỉ Quản trị viên Đại học Đà Nẵng đang hoạt động. Bắt buộc nhập lý do; ghi IDENTITY_VIEWED vào chuỗi audit trong cùng giao dịch trước khi trả danh tính.",
  tags: ["Kiểm duyệt"],
  params: z.object({ reportId: z.uuid() }),
  body: identityRevealBodySchema,
  response: {
    status: 200,
    description: "Danh tính thật của người bị báo cáo",
    schema: z.object({
      userId: z.uuid(),
      displayName: z.string(),
      university: z.string().nullable(),
    }),
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});
