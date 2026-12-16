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
