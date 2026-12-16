import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

const acceptedResponse = z.object({ accepted: z.literal(true) });

export const acceptOrganizerInvitationEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/invitations/{token}/accept",
  operationId: "API-81-ORGANIZER-MEMBER",
  summary: "Chấp nhận lời mời vào đơn vị tổ chức",
  description:
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. Chỉ nhận lời mời ORGANIZER_MEMBER bằng email tài khoản đã xác minh; token chỉ dùng một lần.",
  tags: ["Đơn vị tổ chức"],
  params: z.object({
    token: z
      .string()
      .min(43)
      .max(256)
      .regex(/^[A-Za-z0-9_-]+$/),
  }),
  response: {
    status: 200,
    description: "Đã chấp nhận lời mời",
    schema: acceptedResponse,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "CONSENT_REQUIRED",
    "VALIDATION_ERROR",
    "INVITATION_INVALID",
  ],
});
