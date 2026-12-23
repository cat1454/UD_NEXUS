import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

const acceptedResponse = z.object({ accepted: z.literal(true) });

export const acceptOrganizerInvitationEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/invitations/{token}/accept",
  operationId: "API-81",
  summary: "Chấp nhận lời mời",
  description:
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. Chấp nhận lời mời ORGANIZER_MEMBER, COMPETITION_STAFF, JUDGE hoặc MENTOR bằng email tài khoản hoặc email trường đã xác minh; token chỉ dùng một lần.",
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
    "CONFLICT",
  ],
});

export const previewOrganizerInvitationEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/invitations/{token}",
  operationId: "API-166",
  summary: "Xem trước lời mời",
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
    description: "Thông tin lời mời",
    schema: z.object({
      kind: z.enum(["ORGANIZER_MEMBER", "COMPETITION_STAFF", "JUDGE", "MENTOR"]),
      targetName: z.string(),
      expiresAt: z.iso.datetime(),
    }),
  },
  errors: ["INVITATION_INVALID", "RATE_LIMITED", "VALIDATION_ERROR"],
});
