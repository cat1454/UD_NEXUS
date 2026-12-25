import {
  RESEARCH_ACCEPTANCE_OUTCOMES,
  RESEARCH_DECISION_REASON_MAX_LENGTH,
  RESEARCH_REPORT_NOTE_MAX_LENGTH,
  RESEARCH_TEXT_MAX_LENGTH,
  RESEARCH_TITLE_MAX_LENGTH,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";
import { ORGANIZER_UNIT_TYPES } from "@/lib/competitions/endpoints";

import { readReportForm } from "./report-form";

// PostgreSQL TEXT không lưu được ký tự NUL. Báo lỗi ngay tại trường nhập.
const text = z.string().refine((value) => !value.includes("\u0000"), "Không được chứa ký tự NUL.");
const content = text.max(RESEARCH_TEXT_MAX_LENGTH);
const requiredText = text.trim().min(1);
const searchTerm = text.trim().max(120);
const projectIdParams = z.object({ id: z.uuid() });

const draft = z.strictObject({
  title: requiredText.max(RESEARCH_TITLE_MAX_LENGTH),
  summary: requiredText.max(RESEARCH_TEXT_MAX_LENGTH),
});
const proposal = draft.extend({
  question: content.nullable(),
  objective: content.nullable(),
  method: content.nullable(),
  advisorId: z.uuid().nullable(),
  unitId: z.uuid().nullable(),
});
const created = z.object({ id: z.uuid(), status: z.literal("DRAFT") });

const decisionReason = text.max(RESEARCH_DECISION_REASON_MAX_LENGTH).nullable().optional();
const advisorDecisionBody = z
  .strictObject({
    accept: z.boolean(),
    reason: decisionReason,
  })
  .superRefine((value, ctx) => {
    if (
      !value.accept &&
      (value.reason === undefined || value.reason === null || value.reason.trim().length === 0)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "Bắt buộc nhập lý do khi trả đề tài về bản nháp.",
      });
    }
  });

const advisorDecisionResponse = z.object({
  id: z.uuid(),
  status: z.enum(["AWAITING_UNIT", "DRAFT"]),
  decision: z.object({
    id: z.uuid(),
    stage: z.literal("ADVISOR"),
    approved: z.boolean(),
    reason: z.string().nullable(),
    actorId: z.uuid(),
    createdAt: z.iso.datetime(),
  }),
  updatedAt: z.iso.datetime(),
});

const unitDecisionBody = z
  .strictObject({ approve: z.boolean(), reason: decisionReason })
  .refine((value) => value.approve || Boolean(value.reason?.trim()), {
    path: ["reason"],
    message: "Bắt buộc nhập lý do khi trả đề tài về bản nháp.",
  });

const researchUnitItem = z.object({
  unitId: z.uuid(),
  name: z.string(),
  unitType: z.enum(ORGANIZER_UNIT_TYPES),
  universityId: z.uuid().nullable(),
});

const researchAdvisorItem = z.object({
  userId: z.uuid(),
  displayName: z.string(),
  universityId: z.uuid().nullable(),
});

const lookupErrors = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "ANON_RESTRICTED"] as const;
const sessionErrors = [...lookupErrors, "CSRF_INVALID", "FORBIDDEN", "SERVICE_NOT_READY"] as const;

export const createResearchProjectEndpoint = defineEndpoint({
  operationId: "API-135",
  method: "post",
  path: "/api/v1/research-projects",
  tags: ["Nghiên cứu khoa học"],
  summary: "Tạo bản nháp thuyết minh",
  description:
    "Sinh viên ACTIVE có định danh trường trở thành chủ nhiệm. Cần phiên và X-CSRF-Token.",
  body: draft,
  response: { status: 201, description: "Đã tạo đề tài", schema: created },
  errors: [...sessionErrors, "STUDENT_IDENTITY_REQUIRED"],
});

export const updateResearchProjectEndpoint = defineEndpoint({
  operationId: "API-136",
  method: "patch",
  path: "/api/v1/research-projects/{id}",
  tags: ["Nghiên cứu khoa học"],
  summary: "Sửa bản nháp thuyết minh",
  description:
    "Chỉ chủ nhiệm được sửa khi còn DRAFT. Gửi ít nhất một trường. Bỏ qua trường để giữ giá trị, gửi null để xóa trường tùy chọn. Cần phiên và X-CSRF-Token.",
  params: projectIdParams,
  body: proposal
    .partial()
    .refine((patch) => Object.keys(patch).length > 0, {
      message: "Cần gửi ít nhất một trường để sửa thuyết minh.",
    })
    .meta({ minProperties: 1 }),
  response: {
    status: 200,
    description: "Thuyết minh đã lưu",
    schema: proposal.extend({
      ...created.shape,
      leadId: z.uuid(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    }),
  },
  errors: [...sessionErrors, "NOT_FOUND", "CONFLICT"],
});

export const submitResearchProjectEndpoint = defineEndpoint({
  operationId: "API-139",
  method: "post",
  path: "/api/v1/research-projects/{id}/submit",
  tags: ["Nghiên cứu khoa học"],
  summary: "Gửi thuyết minh cho GVHD",
  description:
    "Chủ nhiệm gửi thuyết minh đầy đủ từ DRAFT sang AWAITING_ADVISOR. Chuyển mọi lời mời PENDING sang EXPIRED và ghi sự kiện Outbox báo người được mời và GVHD trong cùng giao dịch. GVHD đang hướng dẫn đủ số đề tài cho phép (mặc định 2) thì trả `400 VALIDATION_ERROR` ở `advisorId`. Cần phiên và X-CSRF-Token.",
  params: projectIdParams,
  response: {
    status: 200,
    description: "Đã gửi thuyết minh tới GVHD",
    schema: z.object({
      status: z.literal("AWAITING_ADVISOR"),
      expiredInvitations: z.number().int().min(0),
    }),
  },
  errors: [...sessionErrors, "NOT_FOUND", "CONFLICT"],
});

export const advisorDecisionEndpoint = defineEndpoint({
  operationId: "API-140",
  method: "post",
  path: "/api/v1/research-projects/{id}/advisor-decision",
  tags: ["Nghiên cứu khoa học"],
  summary: "GVHD xác nhận hướng dẫn hoặc trả bản nháp",
  description:
    "Chỉ GVHD được gán của đề tài đã gửi được xác nhận (AWAITING_ADVISOR → AWAITING_UNIT) hoặc trả về bản nháp kèm lý do (AWAITING_ADVISOR → DRAFT). Đồng ý khi đang hướng dẫn đủ số đề tài cho phép trả `409 CONFLICT`. Ghi lịch sử quyết định trong cùng giao dịch. Cần phiên và X-CSRF-Token.",
  params: projectIdParams,
  body: advisorDecisionBody,
  response: {
    status: 200,
    description: "Đã ghi nhận quyết định của GVHD",
    schema: advisorDecisionResponse,
  },
  errors: [...sessionErrors, "NOT_FOUND", "CONFLICT"],
});

export const unitDecisionEndpoint = defineEndpoint({
  operationId: "API-141",
  method: "post",
  path: "/api/v1/research-projects/{id}/unit-decision",
  tags: ["Nghiên cứu khoa học"],
  summary: "Đơn vị chủ trì duyệt hoặc trả bản nháp",
  description:
    "Chỉ cán bộ còn hiệu lực của đơn vị chủ trì được duyệt (AWAITING_UNIT → ACTIVE) hoặc trả về bản nháp kèm lý do (AWAITING_UNIT → DRAFT), và chỉ sau khi GVHD đã từng đồng ý; người ngoài phạm vi nhận `404 NOT_FOUND`. Ghi lịch sử quyết định trong cùng giao dịch. Cần phiên và X-CSRF-Token.",
  params: projectIdParams,
  body: unitDecisionBody,
  response: {
    status: 200,
    description: "Đã ghi nhận quyết định của đơn vị chủ trì",
    schema: z.object({
      id: z.uuid(),
      status: z.enum(["ACTIVE", "DRAFT"]),
      decision: advisorDecisionResponse.shape.decision.extend({ stage: z.literal("UNIT") }),
      updatedAt: z.iso.datetime(),
    }),
  },
  errors: [...sessionErrors, "NOT_FOUND", "CONFLICT"],
});

const reportBody = z.strictObject({
  file: z.file().meta({ format: "binary" }),
  note: text.trim().max(RESEARCH_REPORT_NOTE_MAX_LENGTH).optional(),
});

export const submitResearchReportEndpoint = defineEndpoint({
  operationId: "API-142",
  method: "post",
  path: "/api/v1/research-projects/{id}/report",
  tags: ["Nghiên cứu khoa học"],
  summary: "Nộp báo cáo tổng kết",
  description:
    "Chỉ chủ nhiệm được nộp, một lần, khi đề tài đang thực hiện (ACTIVE → AWAITING_ACCEPTANCE). Một tệp PDF, PPTX, PNG hoặc JPEG tối đa 20 MiB, kiểm chữ ký tệp, lưu ở vùng riêng của đề tài; `note` tùy chọn tối đa 500 ký tự. Cần phiên và X-CSRF-Token.",
  params: projectIdParams,
  requestContent: { "multipart/form-data": { schema: reportBody } },
  readBody: readReportForm,
  body: reportBody,
  response: {
    status: 201,
    description: "Đã nộp báo cáo, chờ đơn vị chủ trì nghiệm thu",
    schema: z.object({
      id: z.uuid(),
      status: z.literal("AWAITING_ACCEPTANCE"),
      report: z.object({
        id: z.uuid(),
        note: z.string().nullable(),
        submittedAt: z.iso.datetime(),
      }),
    }),
  },
  errors: [...sessionErrors, "NOT_FOUND", "CONFLICT", "INVALID_FILE_TYPE", "FILE_TOO_LARGE"],
});

export const recordResearchAcceptanceEndpoint = defineEndpoint({
  operationId: "API-143",
  method: "post",
  path: "/api/v1/research-projects/{id}/acceptance",
  tags: ["Nghiên cứu khoa học"],
  summary: "Ghi kết quả nghiệm thu",
  description:
    "Cán bộ còn hiệu lực của đơn vị chủ trì ghi kết luận PASS hoặc FAIL kèm nhận xét, một lần, khi đề tài chờ nghiệm thu (AWAITING_ACCEPTANCE → CLOSED). Chủ nhiệm và cộng sự không được nghiệm thu đề tài của mình; người ngoài phạm vi nhận `404 NOT_FOUND`. Cần phiên và X-CSRF-Token.",
  params: projectIdParams,
  body: z.strictObject({
    outcome: z.enum(RESEARCH_ACCEPTANCE_OUTCOMES),
    comment: requiredText.max(RESEARCH_DECISION_REASON_MAX_LENGTH),
  }),
  response: {
    status: 201,
    description: "Đã ghi kết luận và đóng đề tài",
    schema: z.object({
      id: z.uuid(),
      status: z.literal("CLOSED"),
      acceptance: z.object({
        id: z.uuid(),
        outcome: z.enum(RESEARCH_ACCEPTANCE_OUTCOMES),
        comment: z.string(),
        decidedAt: z.iso.datetime(),
      }),
    }),
  },
  errors: [...sessionErrors, "NOT_FOUND", "CONFLICT"],
});

export const createCompetitionDraftEndpoint = defineEndpoint({
  operationId: "API-146",
  method: "post",
  path: "/api/v1/research-projects/{id}/competition-drafts",
  tags: ["Nghiên cứu khoa học"],
  summary: "Phát triển đề tài thành dự án thi",
  description: [
    "Chủ nhiệm tạo đội `RECRUITING` từ đề tài đã nghiệm thu đạt (`CLOSED` và `PASS`) trong cuộc thi đang nhận đăng ký. Chỉ sao chép tên và tóm tắt; thành viên phải được mời lại (QT16). Gửi lại cùng cuộc thi trả `200` với đội đã tạo (QT17).",
    "Tên đề tài dài hơn 120 ký tự được rút gọn kèm `…`. Nếu trùng tên đội khác trong cuộc thi thì thêm ` (2)`, ` (3)`..., tổng độ dài vẫn không quá 120 ký tự.",
    "Trả `409 ALREADY_IN_TEAM` nếu chủ nhiệm đã thuộc đội khác của cuộc thi; `409 CONFLICT` nếu đề tài chưa nghiệm thu đạt hoặc cuộc thi không còn nhận đăng ký. Cần phiên và X-CSRF-Token.",
  ].join("\n\n"),
  params: projectIdParams,
  body: z.strictObject({ competitionId: z.uuid() }),
  response: {
    status: 201,
    description: "Đã tạo đội thi từ đề tài",
    schema: z.object({
      teamId: z.uuid(),
      status: z.literal("RECRUITING"),
      source: z.literal("RESEARCH"),
    }),
  },
  alternateResponses: [
    {
      status: 200,
      description: "Đề tài đã có đội trong cuộc thi này, trả đội cũ",
      schema: z.object({ teamId: z.uuid() }),
    },
  ],
  errors: [
    ...sessionErrors,
    "NOT_FOUND",
    "STUDENT_IDENTITY_REQUIRED",
    "ALREADY_IN_TEAM",
    "CONFLICT",
  ],
});

export const createTeamResearchDraftEndpoint = defineEndpoint({
  operationId: "API-147",
  method: "post",
  path: "/api/v1/teams/{teamId}/research-draft",
  tags: ["Nghiên cứu khoa học"],
  summary: "Phát triển dự án thi thành đề tài",
  description: [
    "Trưởng nhóm tạo đề tài `DRAFT` từ đội `RECRUITING` hoặc `ELIGIBLE`, dù đã hay chưa đạt giải. Chỉ sao chép tên đội và tóm tắt; Trưởng nhóm làm chủ nhiệm, chưa có GVHD và đơn vị, thành viên phải được mời lại (QT16). Gửi lại trả `200` với đề tài đã tạo, kể cả khi không có body (QT17).",
    "`projectSummary` chỉ dùng khi đội chưa có tóm tắt: lúc đó bắt buộc có nội dung và được ghi vào đội trong cùng giao dịch. Đội đã có tóm tắt thì dùng bản đã lưu.",
    "Người ngoài đội nhận `404 NOT_FOUND`; thành viên thường nhận `403 NOT_TEAM_LEADER`; đội `WITHDRAWN` chưa có đề tài nhận `409 CONFLICT`. Cần phiên và X-CSRF-Token.",
  ].join("\n\n"),
  params: z.object({ teamId: z.uuid() }),
  // Chuỗi trắng vẫn qua lược đồ: phải tìm đề tài đã có trước khi kiểm đầu vào tạo mới (QT17).
  body: z.strictObject({ projectSummary: content.optional() }).optional(),
  response: {
    status: 201,
    description: "Đã tạo đề tài từ đội thi",
    schema: z.object({ projectId: z.uuid() }),
  },
  alternateResponses: [
    {
      status: 200,
      description: "Đội đã có đề tài, trả đề tài cũ",
      schema: z.object({ projectId: z.uuid() }),
    },
  ],
  errors: [
    ...sessionErrors,
    "NOT_FOUND",
    "NOT_TEAM_LEADER",
    "STUDENT_IDENTITY_REQUIRED",
    "CONFLICT",
  ],
});

export const listResearchUnitsEndpoint = defineEndpoint({
  operationId: "API-156",
  method: "get",
  path: "/api/v1/research-projects/units",
  tags: ["Nghiên cứu khoa học"],
  summary: "Tra cứu đơn vị chủ trì NCKH đã phê duyệt",
  description:
    "Người dùng đã đăng nhập tra cứu danh sách đơn vị chủ trì ở trạng thái APPROVED để chọn cho thuyết minh.",
  query: pageQuerySchema.extend({
    universityId: z.uuid().optional(),
    keyword: searchTerm.optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách đơn vị chủ trì đã phê duyệt",
    schema: paginatedSchema(researchUnitItem),
  },
  errors: [...lookupErrors],
});

export const listResearchAdvisorsEndpoint = defineEndpoint({
  operationId: "API-157",
  method: "get",
  path: "/api/v1/research-projects/advisors",
  tags: ["Nghiên cứu khoa học"],
  summary: "Tra cứu Giảng viên hướng dẫn (GVHD) NCKH",
  description:
    "Người dùng đã đăng nhập tra cứu tài khoản STAFF đang hoạt động để chọn làm GVHD. Không trả email hay thông tin cá nhân nhạy cảm.",
  query: pageQuerySchema.extend({
    q: searchTerm.optional(),
    universityId: z.uuid().optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách giảng viên hướng dẫn đủ điều kiện",
    schema: paginatedSchema(researchAdvisorItem),
  },
  errors: [...lookupErrors],
});
