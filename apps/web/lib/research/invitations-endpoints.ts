// Hợp đồng API tuyển cộng sự đề tài NCKH (R02, QT13, T-154):
// API-148 GET /api/v1/research-projects/{id}/candidates
// API-137 POST /api/v1/research-projects/{id}/invitations
// API-149 GET /api/v1/me/research-invitations
// API-138 PATCH /api/v1/research-projects/{id}/invitations/{inviteId}
import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const text = z.string().refine((value) => !value.includes("\u0000"), "Không được chứa ký tự NUL.");
const searchTerm = text.trim().max(120);
const projectIdParams = z.object({ id: z.uuid() });
const invitationParams = z.object({ id: z.uuid(), inviteId: z.uuid() });

const lookupErrors = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "ANON_RESTRICTED"] as const;
const sessionErrors = [...lookupErrors, "CSRF_INVALID", "FORBIDDEN", "SERVICE_NOT_READY"] as const;

const researchCandidateItem = z.object({
  userId: z.uuid(),
  displayName: z.string(),
  universityId: z.uuid(),
});

const myResearchInvitationItem = z.object({
  inviteId: z.uuid(),
  projectId: z.uuid(),
  projectTitle: z.string(),
  inviterName: z.string(),
});

export const listResearchCandidatesEndpoint = defineEndpoint({
  operationId: "API-148",
  method: "get",
  path: "/api/v1/research-projects/{id}/candidates",
  tags: ["Nghiên cứu khoa học"],
  summary: "Tìm sinh viên để mời vào đề tài",
  description:
    "Chủ nhiệm đề tài DRAFT tìm sinh viên ACTIVE có định danh trường và bật sẵn sàng ghép đội, loại trừ chủ nhiệm và người đang có lời mời còn hiệu lực hoặc chưa hết thời gian chờ mời lại. Không trả email, MSSV hay dữ liệu riêng tư.",
  params: projectIdParams,
  query: pageQuerySchema.extend({
    q: searchTerm.optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách sinh viên đủ điều kiện nhận lời mời",
    schema: paginatedSchema(researchCandidateItem),
  },
  errors: [...lookupErrors, "NOT_FOUND", "CONFLICT"],
});

export const inviteResearchCollaboratorEndpoint = defineEndpoint({
  operationId: "API-137",
  method: "post",
  path: "/api/v1/research-projects/{id}/invitations",
  tags: ["Nghiên cứu khoa học"],
  summary: "Mời cộng sự tham gia đề tài",
  description:
    "Chủ nhiệm đề tài DRAFT gửi lời mời tới sinh viên đủ điều kiện (hoặc mời lại người đã DECLINED/EXPIRED sau thời gian chờ bằng cách cập nhật dòng cũ). Đề tài đã đủ số sinh viên cho phép (mặc định 5, tính cả chủ nhiệm) trả `409 CONFLICT`. Cần phiên và X-CSRF-Token.",
  params: projectIdParams,
  body: z.strictObject({
    userId: z.uuid(),
  }),
  response: {
    status: 201,
    description: "Đã gửi lời mời cộng sự",
    schema: z.object({
      inviteId: z.uuid(),
      status: z.literal("PENDING"),
    }),
  },
  errors: [...sessionErrors, "NOT_FOUND", "CONFLICT"],
});

export const listMyResearchInvitationsEndpoint = defineEndpoint({
  operationId: "API-149",
  method: "get",
  path: "/api/v1/me/research-invitations",
  tags: ["Nghiên cứu khoa học"],
  summary: "Xem lời mời đề tài của tôi",
  description:
    "Sinh viên đăng nhập xem danh sách lời mời đề tài đang PENDING của chính mình. Chỉ cung cấp tên đề tài và người mời để quyết định, không cấp quyền đọc hồ sơ đề tài.",
  query: pageQuerySchema,
  response: {
    status: 200,
    description: "Danh sách lời mời đang chờ phản hồi",
    schema: paginatedSchema(myResearchInvitationItem),
  },
  errors: [...lookupErrors],
});

export const respondResearchInvitationEndpoint = defineEndpoint({
  operationId: "API-138",
  method: "patch",
  path: "/api/v1/research-projects/{id}/invitations/{inviteId}",
  tags: ["Nghiên cứu khoa học"],
  summary: "Trả lời lời mời cộng sự đề tài",
  description:
    "Người nhận lời mời chấp nhận (ACCEPTED) hoặc từ chối (DECLINED) khi lời mời đang PENDING và đề tài còn DRAFT. Chỉ ACCEPTED mới cấp quyền cộng sự. Nhận lời khi đề tài đã đủ người trả `409 CONFLICT`. Cần phiên và X-CSRF-Token.",
  params: invitationParams,
  body: z.strictObject({
    accept: z.boolean(),
  }),
  response: {
    status: 200,
    description: "Đã cập nhật trạng thái lời mời",
    schema: z.object({
      status: z.enum(["ACCEPTED", "DECLINED"]),
    }),
  },
  errors: [...sessionErrors, "NOT_FOUND", "CONFLICT"],
});

export const researchInvitationEndpoints = [
  listResearchCandidatesEndpoint,
  inviteResearchCollaboratorEndpoint,
  listMyResearchInvitationsEndpoint,
  respondResearchInvitationEndpoint,
] as const;
