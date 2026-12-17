import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

const memberResponse = z.object({
  organizerUnitId: z.uuid(),
  userId: z.uuid(),
  role: z.enum(["LEAD", "COLLABORATOR"]),
  revokedAt: z.iso.datetime().nullable(),
});
const common = {
  tags: ["Đơn vị tổ chức"],
  params: z.object({ unitId: z.uuid(), userId: z.uuid() }),
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CONSENT_REQUIRED",
    "CSRF_INVALID",
    "NOT_FOUND",
    "FORBIDDEN",
    "CONFLICT",
    "UNIT_NOT_APPROVED",
  ] as const,
};

export const updateOrganizerMemberEndpoint = defineEndpoint({
  ...common,
  method: "patch",
  path: "/api/v1/organizer/units/{unitId}/members/{userId}",
  operationId: "API-80-PATCH",
  summary: "Đổi vai trò thành viên Ban Tổ Chức",
  description: "Chỉ LEAD của đơn vị APPROVED; ghi audit trong cùng transaction.",
  body: z.strictObject({ role: z.enum(["LEAD", "COLLABORATOR"]) }),
  response: { status: 200, description: "Vai trò đã cập nhật", schema: memberResponse },
});

export const revokeOrganizerMemberEndpoint = defineEndpoint({
  ...common,
  method: "delete",
  path: "/api/v1/organizer/units/{unitId}/members/{userId}",
  operationId: "API-80-DELETE",
  summary: "Thu hồi thành viên Ban Tổ Chức",
  description: "Thu hồi mềm bởi LEAD của đơn vị APPROVED; ghi audit trong cùng transaction.",
  response: { status: 204, description: "Thành viên đã bị thu hồi" },
});

export const listOrganizerMembersEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/units/{unitId}/members",
  operationId: "API-163",
  summary: "Danh sách thành viên và lời mời BTC",
  tags: ["Đơn vị tổ chức"],
  params: z.object({ unitId: z.uuid() }),
  response: {
    status: 200,
    description: "Thành viên và lời mời",
    schema: z.object({
      members: z.array(
        z.object({
          userId: z.uuid(),
          displayName: z.string(),
          role: z.string(),
          createdAt: z.iso.datetime(),
        }),
      ),
      invitations: z.array(
        z.object({
          invitationId: z.uuid(),
          email: z.string(),
          role: z.string().nullable(),
          status: z.string(),
          expiresAt: z.iso.datetime(),
        }),
      ),
    }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "CONSENT_REQUIRED", "NOT_FOUND"],
});
