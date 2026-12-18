import { ApiError, assertAccess, type Principal } from "@ud-nexus/core";
import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

const createdJudgeInvitation = z.object({
  invitationId: z.uuid(),
  kind: z.literal("JUDGE"),
  competitionId: z.uuid(),
  status: z.literal("PENDING"),
  deliveryStatus: z.literal("PENDING"),
  expiresAt: z.iso.datetime(),
});

export const createJudgeInvitationsEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions/{competitionId}/judge-invitations",
  operationId: "API-96",
  summary: "Mời giám khảo vào cuộc thi",
  description:
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. Thành viên BTC của cuộc thi có thể mời bằng email; lời mời có hiệu lực 7 ngày và được gửi qua Outbox.",
  tags: ["Chấm điểm"],
  params: z.object({ competitionId: z.uuid() }),
  body: z
    .object({
      emails: z
        .array(
          z
            .email()
            .max(255)
            .refine((email) => email === email.toLowerCase()),
        )
        .min(1)
        .max(50)
        .refine((emails) => new Set(emails).size === emails.length),
    })
    .strict(),
  response: {
    status: 201,
    description: "Đã tạo lời mời JUDGE và yêu cầu gửi email qua Outbox.",
    schema: z.object({ invitations: z.array(createdJudgeInvitation) }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "CONSENT_REQUIRED",
    "VALIDATION_ERROR",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "RATE_LIMITED",
  ],
});

export function assertCanInviteJudge(
  principal: Principal,
  competition: { id: string; organizerUnitId: string },
): void {
  assertAccess(principal, {
    scope: "competition",
    competition,
    roles: ["LEAD", "COLLABORATOR"],
  });
}

export function duplicateJudgeInvite(): never {
  throw new ApiError("CONFLICT", { hint: "Đã có lời mời gần đây cho địa chỉ email này." });
}
