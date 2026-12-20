import { ApiError, assertAccess, type Principal } from "@ud-nexus/core";
import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

const createdMentorInvitation = z.object({
  invitationId: z.uuid(),
  kind: z.literal("MENTOR"),
  competitionId: z.uuid(),
  status: z.literal("PENDING"),
  deliveryStatus: z.literal("PENDING"),
  expiresAt: z.iso.datetime(),
});

export const createMentorInvitationsEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions/{competitionId}/mentor-invitations",
  operationId: "API-95",
  summary: "Mời Cố vấn chuyên môn vào cuộc thi",
  description:
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. Thành viên BTC của cuộc thi có thể mời cố vấn bằng email; lời mời có hiệu lực 7 ngày và được gửi qua Outbox.",
  tags: ["Cố vấn"],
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
    description: "Đã tạo lời mời MENTOR và yêu cầu gửi email qua Outbox.",
    schema: z.object({ invitations: z.array(createdMentorInvitation) }),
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

export function assertCanInviteMentor(
  principal: Principal,
  competition: { id: string; organizerUnitId: string },
): void {
  assertAccess(principal, {
    scope: "competition",
    competition,
    roles: ["LEAD", "COLLABORATOR"],
  });
}

export function duplicateMentorInvite(): never {
  throw new ApiError("CONFLICT", { hint: "Đã có lời mời gần đây cho địa chỉ email này." });
}
