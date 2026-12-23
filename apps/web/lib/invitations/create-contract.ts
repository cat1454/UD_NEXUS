import { ApiError, assertAccess, type Principal } from "@ud-nexus/core";
import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

const createdInvitationSchema = z
  .object({
    invitationId: z.uuid(),
    kind: z.literal("ORGANIZER_MEMBER"),
    organizerUnitId: z.uuid(),
    role: z.enum(["LEAD", "COLLABORATOR"]),
    status: z.literal("PENDING"),
    deliveryStatus: z.literal("PENDING"),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: "OrganizerInvitationCreated" });

export const createOrganizerInvitationEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/units/{unitId}/member-invitations",
  operationId: "API-79",
  summary: "Mời thành viên vào đơn vị tổ chức",
  description:
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. Chỉ LEAD của đơn vị APPROVED được mời.",
  tags: ["Đơn vị tổ chức"],
  params: z.object({ unitId: z.uuid() }),
  body: z
    .object({
      email: z
        .email()
        .max(255)
        .refine((email) => email === email.toLowerCase()),
      role: z.enum(["LEAD", "COLLABORATOR"]),
    })
    .strict(),
  response: {
    status: 201,
    description: "Đã tạo lời mời và yêu cầu gửi trong Outbox; chưa khẳng định email đã được gửi.",
    schema: createdInvitationSchema,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "CONSENT_REQUIRED",
    "FORBIDDEN",
    "NOT_FOUND",
    "UNIT_NOT_APPROVED",
    "CONFLICT",
    "RATE_LIMITED",
    "SERVICE_NOT_READY",
  ],
});

export { createdInvitationSchema };

export function assertCanInviteOrganizerMember(
  principal: Principal,
  unitId: string,
  unitStatus: string | null,
): void {
  if (unitStatus === null) throw new ApiError("NOT_FOUND");
  assertAccess(principal, {
    scope: "organizerUnit",
    organizerUnitId: unitId,
    roles: ["LEAD"],
  });
  if (unitStatus !== "APPROVED") throw new ApiError("UNIT_NOT_APPROVED");
}
