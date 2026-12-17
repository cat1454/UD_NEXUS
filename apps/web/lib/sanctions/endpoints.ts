import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const sanctionParams = z.object({ sanctionId: z.uuid() });
const appealStatus = z.enum(["PENDING", "ACCEPTED", "REJECTED"]);
const sanctionLevel = z.enum(["WARNING", "ANON_RESTRICT_7D", "ACCOUNT_LOCK"]);

export const createAppealEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/sanctions/{sanctionId}/appeals",
  operationId: "API-71",
  summary: "Khiếu nại quyết định chế tài",
  description: [
    "Chỉ người bị chế tài được khiếu nại. Tài khoản SUSPENDED dùng phiên SUSPENDED_APPEAL_ONLY; phạm vi ngoại lệ chỉ áp dụng cho API-71 và API-72.",
    "Mỗi chế tài chỉ nhận một khiếu nại. Lỗi lặp trả APPEAL_ALREADY_SUBMITTED theo catalog.",
  ].join("\n\n"),
  tags: ["Kiểm duyệt"],
  params: sanctionParams,
  body: z.strictObject({ explanation: z.string().trim().min(1).max(2000) }),
  response: {
    status: 201,
    description: "Khiếu nại đang chờ xử lý",
    schema: z.object({ appealId: z.uuid(), status: z.literal("PENDING") }),
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "NOT_FOUND", "APPEAL_ALREADY_SUBMITTED"],
});

export const listMySanctionsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/me/sanctions",
  operationId: "API-72",
  summary: "Xem chế tài và kết quả khiếu nại của tôi",
  description:
    "Chỉ trả chế tài gắn với tài khoản của phiên; phiên SUSPENDED_APPEAL_ONLY được phép gọi API-72.",
  tags: ["Kiểm duyệt"],
  response: {
    status: 200,
    description: "Danh sách chế tài của tài khoản hiện tại",
    schema: z.array(
      z.object({
        sanctionId: z.uuid(),
        level: sanctionLevel,
        reason: z.string(),
        startsAt: z.iso.datetime(),
        endsAt: z.iso.datetime().nullable(),
        appealStatus: appealStatus.nullable(),
      }),
    ),
  },
  errors: ["UNAUTHENTICATED"],
});
