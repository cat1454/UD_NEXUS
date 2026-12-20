import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

export const revokeJudgeInvitationEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions/{competitionId}/invitations/{invitationId}/revoke",
  operationId: "API-168",
  summary: "Thu hồi lời mời hoặc rút Giám khảo, Cố vấn",
  description:
    "Áp dụng cho lời mời JUDGE hoặc MENTOR của cuộc thi (D21); không ghi dữ liệu cá nhân trong lý do.",
  tags: ["Chấm điểm"],
  params: z.object({ competitionId: z.uuid(), invitationId: z.uuid() }),
  body: z.strictObject({ reason: z.string().trim().min(1).max(500) }),
  response: {
    status: 200,
    description: "Lời mời đã thu hồi",
    schema: z.object({ invitationId: z.uuid(), status: z.literal("REVOKED") }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "VALIDATION_ERROR",
    "CONFLICT",
  ],
});
