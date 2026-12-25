// Khai báo API đề tài gợi ý của giảng viên (ADR-58, SC-52, SC-53).
import {
  RESEARCH_TEXT_MAX_LENGTH,
  RESEARCH_TITLE_MAX_LENGTH,
  RESEARCH_TOPIC_APPLICATION_STATUSES,
  RESEARCH_TOPIC_MESSAGE_MAX_LENGTH,
  RESEARCH_TOPIC_REASON_MAX_LENGTH,
  RESEARCH_TOPIC_STATUSES,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

export const RESEARCH_TOPIC_SCOPES = ["open", "applied", "mine"] as const;
export type ResearchTopicScope = (typeof RESEARCH_TOPIC_SCOPES)[number];

const tags = ["Nghiên cứu khoa học"];
// PostgreSQL TEXT không lưu được ký tự NUL. Báo lỗi ngay tại trường nhập.
const text = z.string().refine((value) => !value.includes("\u0000"), "Không được chứa ký tự NUL.");
const requiredText = (max: number) => text.trim().min(1).max(max);
const topicParams = z.object({ id: z.uuid() });
const applicationParams = topicParams.extend({ applicationId: z.uuid() });

const readErrors = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "ANON_RESTRICTED"] as const;
const writeErrors = [...readErrors, "CSRF_INVALID", "FORBIDDEN", "SERVICE_NOT_READY"] as const;

const topicContent = z.strictObject({
  title: requiredText(RESEARCH_TITLE_MAX_LENGTH),
  summary: requiredText(RESEARCH_TEXT_MAX_LENGTH),
});
const applicationStatus = z.enum(RESEARCH_TOPIC_APPLICATION_STATUSES);

const topicItem = z
  .object({
    id: z.uuid(),
    title: z.string(),
    summary: z.string(),
    status: z.enum(RESEARCH_TOPIC_STATUSES),
    advisorName: z.string(),
    universityName: z.string().nullable(),
    createdAt: z.iso.datetime(),
    myApplication: z
      .object({
        id: z.uuid(),
        status: applicationStatus,
        decisionReason: z.string().nullable(),
        projectId: z.uuid().nullable(),
      })
      .nullable()
      .meta({ description: "Đơn của người gọi, không tính đơn đã rút." }),
    pendingCount: z
      .int()
      .nullable()
      .meta({ description: "Số đơn đang chờ; chỉ có giá trị với giảng viên đăng đề tài." }),
  })
  .meta({ id: "ResearchTopic" });

const applicationItem = z
  .object({
    id: z.uuid(),
    status: applicationStatus,
    applicantName: z.string(),
    universityName: z.string().nullable(),
    message: z.string().nullable(),
    decisionReason: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "ResearchTopicApplication" });

export type ResearchTopicItem = z.output<typeof topicItem>;
export type ResearchTopicApplicationItem = z.output<typeof applicationItem>;

export const listResearchTopicsEndpoint = defineEndpoint({
  operationId: "API-208",
  method: "get",
  path: "/api/v1/research-topics",
  tags,
  summary: "Danh sách đề tài gợi ý",
  description:
    "`open`: đề tài đang nhận của giảng viên còn hoạt động. `applied`: đề tài người gọi đã ứng tuyển. `mine`: đề tài người gọi đăng, gồm cả đã đóng.",
  query: pageQuerySchema.extend({
    scope: z.enum(RESEARCH_TOPIC_SCOPES).default("open"),
    q: text.trim().max(120).optional(),
  }),
  response: {
    status: 200,
    description: "Đề tài gợi ý, mới nhất trước",
    schema: paginatedSchema(topicItem),
  },
  errors: readErrors,
});

export const createResearchTopicEndpoint = defineEndpoint({
  operationId: "API-209",
  method: "post",
  path: "/api/v1/research-topics",
  tags,
  summary: "Đăng đề tài gợi ý",
  description: "Chỉ Cán bộ, giảng viên. Cần phiên và X-CSRF-Token.",
  body: topicContent,
  response: {
    status: 201,
    description: "Đã đăng",
    schema: z.object({ id: z.uuid(), status: z.literal("OPEN") }),
  },
  errors: writeErrors,
});

export const updateResearchTopicEndpoint = defineEndpoint({
  operationId: "API-210",
  method: "patch",
  path: "/api/v1/research-topics/{id}",
  tags,
  summary: "Sửa hoặc đóng đề tài gợi ý",
  description:
    "Chỉ người đăng, khi đề tài còn mở. Đóng thì mọi đơn đang chờ chuyển sang từ chối và người gửi được báo. Không mở lại.",
  params: topicParams,
  body: topicContent
    .extend({ status: z.literal("CLOSED") })
    .partial()
    .refine((patch) => Object.keys(patch).length > 0, {
      message: "Cần gửi ít nhất một trường để sửa.",
    })
    .meta({ minProperties: 1 }),
  response: {
    status: 200,
    description: "Đề tài sau khi sửa",
    schema: z.object({ id: z.uuid(), status: z.enum(RESEARCH_TOPIC_STATUSES) }),
  },
  errors: [...writeErrors, "NOT_FOUND", "CONFLICT"],
});

export const listTopicApplicationsEndpoint = defineEndpoint({
  operationId: "API-211",
  method: "get",
  path: "/api/v1/research-topics/{id}/applications",
  tags,
  summary: "Đơn ứng tuyển của một đề tài gợi ý",
  description: "Chỉ người đăng đề tài. Không gồm đơn đã rút.",
  params: topicParams,
  query: pageQuerySchema,
  response: {
    status: 200,
    description: "Đơn ứng tuyển, gửi trước xếp trước",
    schema: paginatedSchema(applicationItem),
  },
  errors: [...readErrors, "NOT_FOUND"],
});

export const applyToTopicEndpoint = defineEndpoint({
  operationId: "API-212",
  method: "post",
  path: "/api/v1/research-topics/{id}/applications",
  tags,
  summary: "Ứng tuyển đề tài gợi ý",
  description:
    "Sinh viên ACTIVE có định danh trường. 409 khi đề tài đã đóng hoặc đã có đơn chưa rút, kể cả đơn bị từ chối.",
  params: topicParams,
  body: z.strictObject({ message: requiredText(RESEARCH_TOPIC_MESSAGE_MAX_LENGTH) }),
  response: {
    status: 201,
    description: "Đã gửi đơn",
    schema: z.object({ id: z.uuid(), status: z.literal("PENDING") }),
  },
  errors: [...writeErrors, "STUDENT_IDENTITY_REQUIRED", "NOT_FOUND", "CONFLICT"],
});

export const decideTopicApplicationEndpoint = defineEndpoint({
  operationId: "API-213",
  method: "patch",
  path: "/api/v1/research-topics/{id}/applications/{applicationId}",
  tags,
  summary: "Nhận hoặc từ chối đơn ứng tuyển",
  description:
    "Chỉ người đăng đề tài. Nhận thì trong cùng giao dịch: tạo bản nháp đề tài do sinh viên làm chủ nhiệm và chọn sẵn giảng viên hướng dẫn, đóng đề tài gợi ý, từ chối các đơn còn chờ. 409 khi giảng viên đã đủ đề tài hướng dẫn (ADR-56) hoặc sinh viên không còn đủ điều kiện.",
  params: applicationParams,
  body: z.strictObject({
    accept: z.boolean(),
    reason: text.trim().max(RESEARCH_TOPIC_REASON_MAX_LENGTH).optional(),
  }),
  response: {
    status: 200,
    description: "Kết quả",
    schema: z.object({
      id: z.uuid(),
      status: z.enum(["ACCEPTED", "DECLINED"]),
      projectId: z.uuid().nullable(),
    }),
  },
  errors: [...writeErrors, "NOT_FOUND", "CONFLICT"],
});

export const withdrawTopicApplicationEndpoint = defineEndpoint({
  operationId: "API-214",
  method: "delete",
  path: "/api/v1/research-topics/{id}/applications/{applicationId}",
  tags,
  summary: "Rút đơn ứng tuyển",
  description: "Chỉ người gửi, khi đơn còn chờ. Rút xong gửi lại được nếu đề tài còn mở.",
  params: applicationParams,
  response: {
    status: 200,
    description: "Đã rút",
    schema: z.object({ id: z.uuid(), status: z.literal("WITHDRAWN") }),
  },
  errors: [...writeErrors, "NOT_FOUND", "CONFLICT"],
});

export const researchTopicEndpoints = [
  listResearchTopicsEndpoint,
  createResearchTopicEndpoint,
  updateResearchTopicEndpoint,
  listTopicApplicationsEndpoint,
  applyToTopicEndpoint,
  decideTopicApplicationEndpoint,
  withdrawTopicApplicationEndpoint,
] as const;
