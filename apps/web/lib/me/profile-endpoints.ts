// Hợp đồng API-06, API-07, API-09, API-10, API-12: Hồ sơ năng lực tự động tổng hợp (U03, QT11, T-050).
import { DROP_AXES } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const PROFILE_TAGS = ["Hồ sơ & Xác minh"] as const;

const noNul = (value: string) => !value.includes("\u0000");
const NUL_MESSAGE = "Không được chứa ký tự NUL.";

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const optionalNullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(noNul, { message: NUL_MESSAGE })
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value));

const optionalNullableHttpUrl = z
  .string()
  .trim()
  .max(2000)
  .refine(noNul, { message: NUL_MESSAGE })
  .refine((value) => value === "" || isHttpUrl(value), {
    message: "URL phải bắt đầu bằng http:// hoặc https://.",
  })
  .nullable()
  .optional()
  .transform((value) => (value === "" ? null : value));

export const universitySummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
});

export const achievementItemSchema = z.object({
  resultId: z.uuid(),
  competitionId: z.uuid(),
  competitionSlug: z.string(),
  competitionTitle: z.string(),
  roundId: z.uuid(),
  roundName: z.string(),
  teamId: z.uuid(),
  teamName: z.string(),
  outcome: z.enum(["AWARDED", "ADVANCED"]),
  awardTitle: z.string().nullable(),
  publicSummary: z.string().nullable(),
  certificateKey: z.string().nullable(),
  publishedAt: z.iso.datetime().nullable(),
});

export const pblProjectSchema = z.object({
  projectId: z.uuid(),
  title: z.string(),
  course: z.string().nullable(),
  semester: z.string().nullable(),
  year: z.number().int().nullable(),
  summary: z.string().nullable(),
  linkUrl: z.string().nullable(),
  source: z.enum(["MANUAL", "SUGGESTED"]),
  competitionId: z.uuid().nullable(),
  isPublic: z.boolean(),
  createdAt: z.iso.datetime(),
});

export const takeawayCardItemSchema = z.object({
  takeawayCardId: z.uuid(),
  roomId: z.uuid().nullable(),
  prompt: z.string(),
  ownStatement: z.string(),
  pinnedPoints: z.array(z.object({ alias: z.string().nullable(), body: z.string() })),
  isPublic: z.boolean(),
  createdAt: z.iso.datetime(),
});

export const thinkingAxisItemSchema = z.object({
  axis: z.enum(DROP_AXES),
  score: z.number().int().min(0),
  count: z.number().int().min(0),
  normalized: z.number().int().min(0).max(100),
});

export const thinkingAxesSchema = z.object({
  totalSessions: z.number().int().min(0),
  axes: z.array(thinkingAxisItemSchema),
});

export const revealedContactSchema = z.object({
  connectionId: z.uuid(),
  postId: z.uuid(),
  userId: z.uuid(),
  displayName: z.string(),
  email: z.string(),
  university: universitySummarySchema.nullable(),
  revealedAt: z.iso.datetime().nullable(),
});

export const myProfileSchema = z.object({
  userId: z.uuid(),
  email: z.string(),
  schoolEmail: z.string().nullable(),
  displayName: z.string(),
  bio: z.string().nullable(),
  systemRole: z.enum(["STUDENT", "STAFF", "ADMIN"]),
  verificationStatus: z.enum(["DOMAIN_VERIFIED", "UNVERIFIED", "MANUALLY_VERIFIED"]),
  accountStatus: z.enum(["ACTIVE", "ANON_RESTRICTED", "SUSPENDED"]),
  studentCode: z.string().nullable(),
  university: universitySummarySchema.nullable(),
  readyForTeaming: z.boolean(),
  axisChartPublic: z.boolean(),
  achievements: z.array(achievementItemSchema),
  pblProjects: z.array(pblProjectSchema),
  takeawayCards: z.array(takeawayCardItemSchema),
  thinkingAxes: thinkingAxesSchema,
  contacts: z.array(revealedContactSchema),
});

export const getMyProfileEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/me",
  operationId: "API-06",
  summary: "Xem hồ sơ năng lực tổng hợp của tôi",
  description: [
    "Trả hồ sơ năng lực tự động tổng hợp của người dùng đang đăng nhập: thông tin tài khoản, huy hiệu xác thực, trường, trạng thái sẵn sàng ghép đội, thành tích cuộc thi đã công bố (`PUBLISHED` và `AWARDED`/`ADVANCED`, không lộ `STAGED` hay `internal_rank`), đồ án PBL, Thẻ tổng kết, biểu đồ 4 trục tư duy và danh sách liên hệ đã định danh (`REVEALED`).",
  ].join("\n\n"),
  tags: PROFILE_TAGS,
  response: {
    status: 200,
    description: "Hồ sơ năng lực tổng hợp",
    schema: myProfileSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED"],
});

export const updateMyProfileEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/me/profile",
  operationId: "API-07",
  summary: "Cập nhật hồ sơ và quyền riêng tư",
  description:
    "Cập nhật tên hiển thị (`displayName`), giới thiệu ngắn (`bio` ≤ 300 ký tự), trạng thái sẵn sàng ghép đội (`readyForTeaming`) và cấu hình công khai biểu đồ 4 trục (`axisChartPublic`).",
  tags: PROFILE_TAGS,
  body: z.object({
    displayName: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine(noNul, { message: NUL_MESSAGE })
      .optional(),
    readyForTeaming: z.boolean().optional(),
    axisChartPublic: z.boolean().optional(),
    bio: optionalNullableText(300),
  }),
  response: {
    status: 200,
    description: "Hồ sơ năng lực sau cập nhật",
    schema: myProfileSchema,
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED"],
});

export const createPblProjectEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/me/pbl-projects",
  operationId: "API-09",
  summary: "Thêm đồ án học phần (PBL)",
  description: "Sinh viên thêm đồ án học phần vào hồ sơ năng lực cá nhân.",
  tags: PROFILE_TAGS,
  body: z.object({
    title: z.string().trim().min(1).max(255).refine(noNul, { message: NUL_MESSAGE }),
    course: optionalNullableText(150),
    semester: optionalNullableText(50),
    year: z.number().int().min(2000).max(2100).nullable().optional(),
    summary: optionalNullableText(500),
    linkUrl: optionalNullableHttpUrl,
    isPublic: z.boolean().optional(),
  }),
  response: {
    status: 201,
    description: "Đồ án PBL vừa tạo",
    schema: pblProjectSchema,
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

const projectParams = z.object({ projectId: z.uuid() });

export const updatePblProjectEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/me/pbl-projects/{projectId}",
  operationId: "API-10",
  summary: "Cập nhật đồ án học phần (PBL)",
  description:
    "Sinh viên cập nhật đồ án PBL của chính mình. Không tồn tại hoặc thuộc người khác trả `404 NOT_FOUND`.",
  tags: PROFILE_TAGS,
  params: projectParams,
  body: z.object({
    title: z.string().trim().min(1).max(255).refine(noNul, { message: NUL_MESSAGE }).optional(),
    course: optionalNullableText(150),
    semester: optionalNullableText(50),
    year: z.number().int().min(2000).max(2100).nullable().optional(),
    summary: optionalNullableText(500),
    linkUrl: optionalNullableHttpUrl,
    isPublic: z.boolean().optional(),
  }),
  response: {
    status: 200,
    description: "Đồ án PBL sau cập nhật",
    schema: pblProjectSchema,
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});

export const deletePblProjectEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/me/pbl-projects/{projectId}",
  operationId: "API-10-delete",
  summary: "Xóa đồ án học phần (PBL)",
  description:
    "Sinh viên xóa đồ án PBL của chính mình. Không tồn tại hoặc thuộc người khác trả `404 NOT_FOUND`.",
  tags: PROFILE_TAGS,
  params: projectParams,
  response: {
    status: 204,
    description: "Đã xóa đồ án PBL",
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});

export const updateTakeawayCardVisibilityEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/me/takeaway-cards/{cardId}",
  operationId: "API-12",
  summary: "Đặt chế độ hiển thị của Thẻ tổng kết",
  description:
    "Sinh viên bật/tắt công khai Thẻ tổng kết của chính mình trên hồ sơ năng lực (QT11). Không tồn tại hoặc thuộc người khác trả `404 NOT_FOUND`.",
  tags: PROFILE_TAGS,
  params: z.object({ cardId: z.uuid() }),
  body: z.object({
    isPublic: z.boolean(),
  }),
  response: {
    status: 200,
    description: "Thẻ tổng kết sau cập nhật",
    schema: takeawayCardItemSchema,
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"],
});

export const meProfileEndpoints = [
  getMyProfileEndpoint,
  updateMyProfileEndpoint,
  createPblProjectEndpoint,
  updatePblProjectEndpoint,
  deletePblProjectEndpoint,
  updateTakeawayCardVisibilityEndpoint,
] as const;
