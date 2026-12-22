// Hợp đồng tin tuyển thành viên của đội (U05, T-423): API-183 đến API-187.
import {
  DROP_AXES,
  TEAM_RECRUITMENT_CLOSED_REASONS,
  TEAM_RECRUITMENT_DESCRIPTION_MAX_LENGTH,
  TEAM_RECRUITMENT_STATUSES,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Đội thi"] as const;
const MAX_SLOTS = 50;

const params = z.object({
  teamId: z.uuid().meta({ description: "Mã định danh UUIDv7 của đội thi." }),
});

const description = z
  .string()
  .trim()
  .min(1, "Viết vài dòng giới thiệu đội và người đội cần.")
  .max(
    TEAM_RECRUITMENT_DESCRIPTION_MAX_LENGTH,
    `Giới thiệu tối đa ${TEAM_RECRUITMENT_DESCRIPTION_MAX_LENGTH} ký tự.`,
  )
  .refine((value) => !value.includes("\u0000"), "Không được chứa ký tự NUL.");
const slots = z.number().int().min(1, "Cần tuyển ít nhất 1 người.").max(MAX_SLOTS);
const applyDeadline = z.iso.datetime({ offset: true }).meta({
  description: "Hạn nhận đơn, trong tương lai và không sau hạn đăng ký của cuộc thi.",
});

export const teamRecruitmentBodySchema = z.strictObject({
  description,
  neededAxis: z.enum(DROP_AXES),
  slots,
  applyDeadline,
});

export const teamRecruitmentSchema = z.object({
  recruitmentId: z.uuid(),
  teamId: z.uuid(),
  description: z.string(),
  neededAxis: z.enum(DROP_AXES),
  slots: z.number().int().min(1),
  applyDeadline: z.string().meta({ format: "date-time" }),
  status: z.enum(TEAM_RECRUITMENT_STATUSES),
  closedReason: z.enum(TEAM_RECRUITMENT_CLOSED_REASONS).nullable(),
  createdAt: z.string().meta({ format: "date-time" }),
});

const listItem = teamRecruitmentSchema.omit({ status: true, closedReason: true }).extend({
  teamName: z.string(),
  memberCount: z.number().int().min(0),
  maxTeamSize: z.number().int().min(1),
  universities: z.array(z.object({ id: z.uuid(), code: z.string(), name: z.string() })),
  competition: z.object({ id: z.uuid(), slug: z.string(), title: z.string() }),
});

export const teamRecruitmentListSchema = paginatedSchema(listItem);

const WRITE_ERRORS = [
  "UNAUTHENTICATED",
  "CSRF_INVALID",
  "ACCOUNT_SUSPENDED",
  "NOT_TEAM_LEADER",
  "NOT_FOUND",
  "CONFLICT",
] as const;

export const listTeamRecruitmentsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/team-recruitments",
  operationId: "API-183",
  summary: "Danh sách đội đang tuyển thành viên",
  description:
    "Tin đang nhận đơn của các đội còn chỗ, tin mới đứng trước. Không xếp hạng theo điều kiện liên trường. Lọc theo cuộc thi, mảng cần, trường có thành viên trong đội và số chỗ tối thiểu. Phản hồi chỉ có tên đội, trường và nội dung tin, không có tên, email hay MSSV của thành viên.",
  tags: TAGS,
  query: pageQuerySchema.extend({
    competitionId: z.uuid().optional(),
    neededAxis: z.enum(DROP_AXES).optional(),
    universityId: z.uuid().optional(),
    minSlots: z.coerce.number().int().min(1).max(MAX_SLOTS).optional().meta({
      description: "Chỉ lấy đội còn cần ít nhất số người này, để nhóm bạn tìm đội cùng vào.",
    }),
  }),
  response: {
    status: 200,
    description: "Danh sách tin tuyển có phân trang",
    schema: teamRecruitmentListSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED"],
});

export const getTeamRecruitmentEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/teams/{teamId}/recruitment",
  operationId: "API-184",
  summary: "Tin tuyển gần nhất của đội",
  description:
    "Thành viên đội xem tin gần nhất, kể cả khi đã đóng, kèm lý do đóng. `recruitment` là `null` khi đội chưa đăng tin nào.",
  tags: TAGS,
  params,
  response: {
    status: 200,
    description: "Tin tuyển gần nhất",
    schema: z.object({ recruitment: teamRecruitmentSchema.nullable() }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_FOUND"],
});

export const createTeamRecruitmentEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/{teamId}/recruitment",
  operationId: "API-185",
  summary: "Đăng tin tuyển thành viên",
  description:
    "Trưởng nhóm đăng tin khi cuộc thi còn nhận đăng ký và đội còn chỗ. Mỗi đội có tối đa một tin đang mở, đăng thêm trả `409 CONFLICT`. Số người cần vượt số chỗ còn lại hoặc hạn nhận đơn ngoài khoảng cho phép trả `400 VALIDATION_ERROR`. Phần giới thiệu có email, số điện thoại, MSSV, liên kết hoặc từ cấm trả `400 CONTENT_FILTERED`.",
  tags: TAGS,
  params,
  body: teamRecruitmentBodySchema,
  response: { status: 201, description: "Đã đăng tin", schema: teamRecruitmentSchema },
  errors: [...WRITE_ERRORS, "CONTENT_FILTERED", "TEAM_FULL", "ROUND_NOT_OPEN"],
});

export const updateTeamRecruitmentEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/teams/{teamId}/recruitment",
  operationId: "API-186",
  summary: "Sửa tin tuyển đang mở",
  description:
    "Trưởng nhóm sửa một hoặc nhiều trường của tin đang mở. Tin giữ nguyên thời điểm đăng nên không lên đầu danh sách. Tin đã đóng trả `409 CONFLICT`.",
  tags: TAGS,
  params,
  body: teamRecruitmentBodySchema
    .partial()
    .refine((body) => Object.keys(body).length > 0, "Gửi ít nhất một trường cần sửa."),
  response: { status: 200, description: "Đã sửa tin", schema: teamRecruitmentSchema },
  errors: [...WRITE_ERRORS, "CONTENT_FILTERED"],
});

export const closeTeamRecruitmentEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/{teamId}/recruitment/close",
  operationId: "API-187",
  summary: "Đóng tin tuyển",
  description:
    "Trưởng nhóm đóng tin đang mở. Tin đã đóng hoặc chưa có tin nào trả `409 CONFLICT`. Đội có thể đăng tin mới sau đó.",
  tags: TAGS,
  params,
  response: { status: 200, description: "Đã đóng tin", schema: teamRecruitmentSchema },
  errors: WRITE_ERRORS,
});

export const teamRecruitmentEndpoints = [
  listTeamRecruitmentsEndpoint,
  getTeamRecruitmentEndpoint,
  createTeamRecruitmentEndpoint,
  updateTeamRecruitmentEndpoint,
  closeTeamRecruitmentEndpoint,
];
