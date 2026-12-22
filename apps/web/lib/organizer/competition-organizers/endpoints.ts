// API-193…196: Ban Tổ Chức của từng cuộc thi (B10, N14, ADR-44, T-438).
import { ORGANIZER_MEMBER_ROLES } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const role = z.enum(ORGANIZER_MEMBER_ROLES);
const TAGS = ["Đơn vị tổ chức"];
const READ_ERRORS = [
  "UNAUTHENTICATED",
  "ACCOUNT_SUSPENDED",
  "CONSENT_REQUIRED",
  "NOT_FOUND",
] as const;
const WRITE_ERRORS = [
  ...READ_ERRORS,
  "CSRF_INVALID",
  "FORBIDDEN",
  "CONFLICT",
  "UNIT_NOT_APPROVED",
] as const;
const competitionParams = z.object({ competitionId: z.uuid() });
const organizerParams = z.object({ competitionId: z.uuid(), userId: z.uuid() });

export const competitionOrganizerSchema = z
  .object({ competitionId: z.uuid(), userId: z.uuid(), role })
  .meta({ id: "CompetitionOrganizer" });

export const competitionOrganizerListSchema = z
  .object({
    canManage: z.boolean(),
    organizers: z.array(
      z.object({
        userId: z.uuid(),
        displayName: z.string(),
        role,
        createdAt: z.iso.datetime(),
      }),
    ),
    invitations: z.array(
      z.object({
        invitationId: z.uuid(),
        email: z.string(),
        role,
        status: z.enum(["PENDING", "ACCEPTED", "EXPIRED", "REVOKED"]),
        expiresAt: z.iso.datetime(),
      }),
    ),
  })
  .meta({ id: "CompetitionOrganizerList" });

export const createdCompetitionOrganizerInvitationSchema = z
  .object({
    invitationId: z.uuid(),
    kind: z.literal("COMPETITION_STAFF"),
    competitionId: z.uuid(),
    role,
    status: z.literal("PENDING"),
    deliveryStatus: z.literal("PENDING"),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: "CompetitionOrganizerInvitationCreated" });

export const listCompetitionOrganizersEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/competitions/{competitionId}/organizers",
  operationId: "API-193",
  summary: "Ban Tổ Chức và lời mời của cuộc thi",
  description:
    "Người trong Ban Tổ Chức của cuộc thi. Lời mời kèm email chỉ trả cho Chủ trì cuộc thi hoặc Chủ trì đơn vị; Cộng tác viên nhận danh sách lời mời rỗng.",
  tags: TAGS,
  params: competitionParams,
  response: {
    status: 200,
    description: "Danh sách Ban Tổ Chức",
    schema: competitionOrganizerListSchema,
  },
  errors: [...READ_ERRORS],
});

export const createCompetitionOrganizerInvitationEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions/{competitionId}/organizer-invitations",
  operationId: "API-194",
  summary: "Mời người vào Ban Tổ Chức của cuộc thi",
  description:
    "Yêu cầu session cookie, CORE_PROCESSING và X-CSRF-Token. Chủ trì cuộc thi hoặc Chủ trì đơn vị được mời; lời mời có hiệu lực 7 ngày, dùng một lần và gửi qua Outbox.",
  tags: TAGS,
  params: competitionParams,
  body: z.strictObject({
    email: z
      .email()
      .max(255)
      .refine((email) => email === email.toLowerCase()),
    role,
  }),
  response: {
    status: 201,
    description: "Đã tạo lời mời và yêu cầu gửi trong Outbox; chưa khẳng định email đã được gửi.",
    schema: createdCompetitionOrganizerInvitationSchema,
  },
  errors: [...WRITE_ERRORS, "RATE_LIMITED"],
});

export const assignCompetitionOrganizerEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/organizer/competitions/{competitionId}/organizers/{userId}",
  operationId: "API-195",
  summary: "Giao hoặc đổi vai trò trong Ban Tổ Chức của cuộc thi",
  description:
    "Chủ trì cuộc thi hoặc Chủ trì đơn vị. Người nhận phải đang ở Ban Tổ Chức của cuộc thi hoặc là thành viên của đơn vị sở hữu; người khác cần được mời qua email. Không hạ vai trò Chủ trì cuối cùng.",
  tags: TAGS,
  params: organizerParams,
  body: z.strictObject({ role }),
  response: {
    status: 200,
    description: "Vai trò hiện tại",
    schema: competitionOrganizerSchema,
  },
  errors: [...WRITE_ERRORS],
});

export const revokeCompetitionOrganizerEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/organizer/competitions/{competitionId}/organizers/{userId}",
  operationId: "API-196",
  summary: "Thu hồi người khỏi Ban Tổ Chức của cuộc thi",
  description:
    "Chủ trì cuộc thi hoặc Chủ trì đơn vị. Có hiệu lực ngay ở yêu cầu kế tiếp. Không gỡ Chủ trì cuối cùng.",
  tags: TAGS,
  params: organizerParams,
  response: { status: 204, description: "Đã thu hồi" },
  errors: [...WRITE_ERRORS],
});
