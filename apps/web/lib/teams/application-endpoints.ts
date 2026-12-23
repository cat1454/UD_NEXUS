// Hợp đồng đơn đăng ký vào đội (U06, T-424): API-188 đến API-192.
import {
  TEAM_APPLICATION_MESSAGE_MAX_LENGTH,
  TEAM_APPLICATION_STATUSES,
  VERIFICATION_STATUSES,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Đội thi"] as const;

export const teamApplicationSchema = z.object({
  applicationId: z.uuid(),
  recruitmentId: z.uuid(),
  teamId: z.uuid(),
  message: z.string().nullable(),
  status: z.enum(TEAM_APPLICATION_STATUSES),
  createdAt: z.string().meta({ format: "date-time" }),
  decidedAt: z.string().meta({ format: "date-time" }).nullable(),
});
const university = z.object({ id: z.uuid(), code: z.string(), name: z.string() });

export const receivedApplicationListSchema = paginatedSchema(
  teamApplicationSchema.extend({
    applicant: z.object({
      userId: z.uuid(),
      fullName: z.string(),
      verificationStatus: z.enum(VERIFICATION_STATUSES),
      university: university.nullable(),
    }),
  }),
);
export const myApplicationListSchema = paginatedSchema(
  teamApplicationSchema.extend({
    teamName: z.string(),
    competition: z.object({ id: z.uuid(), slug: z.string(), title: z.string() }),
  }),
);

const applicationParams = z.object({
  applicationId: z.uuid().meta({ description: "Mã đơn đăng ký vào đội." }),
});
const listQuery = pageQuerySchema.extend({ status: z.enum(TEAM_APPLICATION_STATUSES).optional() });

export const submitTeamApplicationEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/team-recruitments/{recruitmentId}/applications",
  operationId: "API-188",
  summary: "Gửi đơn vào đội",
  description:
    "Sinh viên có định danh hợp lệ gửi đơn cho tin đang mở, có thể gửi cho nhiều đội trong cùng cuộc thi. Đã có đội trong cuộc thi trả `409 ALREADY_IN_TEAM`. Đang có đơn chờ ở đội này, tin đã đóng hoặc đơn trước cho chính tin này đã bị từ chối trả `409 CONFLICT`.",
  tags: TAGS,
  params: z.object({ recruitmentId: z.uuid().meta({ description: "Mã tin tuyển." }) }),
  body: z.strictObject({
    message: z
      .string()
      .trim()
      .min(1)
      .max(TEAM_APPLICATION_MESSAGE_MAX_LENGTH)
      .refine((value) => !value.includes("\u0000"), "Không được chứa ký tự NUL.")
      .optional()
      .meta({ description: "Lời nhắn gửi Trưởng nhóm." }),
  }),
  response: { status: 201, description: "Đã gửi đơn", schema: teamApplicationSchema },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "STUDENT_IDENTITY_REQUIRED",
    "CONTENT_FILTERED",
    "NOT_FOUND",
    "ALREADY_IN_TEAM",
    "CONFLICT",
  ],
});

export const listTeamApplicationsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/teams/{teamId}/applications",
  operationId: "API-189",
  summary: "Đơn gửi vào đội",
  description:
    "Chỉ Trưởng nhóm xem được, đơn mới đứng trước. Có họ tên, trường và trạng thái xác minh của người nộp, không có email hoặc MSSV.",
  tags: TAGS,
  params: z.object({ teamId: z.uuid().meta({ description: "Mã định danh đội thi." }) }),
  query: listQuery,
  response: {
    status: 200,
    description: "Danh sách đơn có phân trang",
    schema: receivedApplicationListSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_TEAM_LEADER", "NOT_FOUND"],
});

export const listMyTeamApplicationsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/me/team-applications",
  operationId: "API-190",
  summary: "Đơn vào đội của tôi",
  description: "Đơn mới đứng trước. Trạng thái CANCELLED nghĩa là bạn đã vào một đội khác.",
  tags: TAGS,
  query: listQuery,
  response: {
    status: 200,
    description: "Danh sách đơn có phân trang",
    schema: myApplicationListSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED"],
});

export const withdrawTeamApplicationEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/team-applications/{applicationId}/withdraw",
  operationId: "API-191",
  summary: "Rút đơn đang chờ",
  description:
    "Người nộp rút đơn đang chờ. Đơn đã có kết quả trả `409 CONFLICT`; đơn của người khác trả `404 NOT_FOUND`.",
  tags: TAGS,
  params: applicationParams,
  response: { status: 200, description: "Đã rút đơn", schema: teamApplicationSchema },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "NOT_FOUND", "CONFLICT"],
});

export const decideTeamApplicationEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/team-applications/{applicationId}/decision",
  operationId: "API-192",
  summary: "Nhận hoặc từ chối đơn",
  description:
    "Trưởng nhóm trả lời đơn đang chờ. Khi nhận, hệ thống kiểm lại chỗ trống, hạn đăng ký, định danh và một đội mỗi cuộc thi trong cùng giao dịch, thêm thành viên, tính lại QT3 và hủy các đơn đang chờ khác của người này trong cuộc thi. Nhận được cả khi tin đã đóng nếu đội còn chỗ.",
  tags: TAGS,
  params: applicationParams,
  body: z.strictObject({ decision: z.enum(["ACCEPT", "REJECT"]) }),
  response: { status: 200, description: "Đã trả lời đơn", schema: teamApplicationSchema },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_TEAM_LEADER",
    "NOT_FOUND",
    "CONFLICT",
    "ALREADY_IN_TEAM",
    "TEAM_FULL",
    "DEADLINE_PASSED",
  ],
});

export const teamApplicationEndpoints = [
  submitTeamApplicationEndpoint,
  listTeamApplicationsEndpoint,
  listMyTeamApplicationsEndpoint,
  withdrawTeamApplicationEndpoint,
  decideTeamApplicationEndpoint,
];
