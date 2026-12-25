// Hợp đồng API tra cứu hồ sơ và tải báo cáo tổng kết (R08, QT13, QT15, QT16, T-159).
import {
  RESEARCH_ACCEPTANCE_OUTCOMES,
  RESEARCH_DECISION_STAGES,
  RESEARCH_LINK_DIRECTIONS,
  RESEARCH_MEMBER_STATUSES,
  RESEARCH_PROJECT_STATUSES,
  RESEARCH_VIEWER_ROLES,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const params = z.object({ id: z.uuid() });
const tags = ["Nghiên cứu khoa học"];
const readErrors = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "ANON_RESTRICTED"] as const;
const binary = { type: "string", format: "binary" } as const;
const status = z.enum(RESEARCH_PROJECT_STATUSES);
const outcome = z.enum(RESEARCH_ACCEPTANCE_OUTCOMES);
const person = z.object({ userId: z.uuid(), displayName: z.string() });
const student = person.extend({ universityName: z.string().nullable() });
const unit = z.object({ unitId: z.uuid(), name: z.string() });

const listItem = z.object({
  id: z.uuid(),
  title: z.string(),
  status,
  outcome: outcome.nullable(),
  myRoles: z.array(z.enum(RESEARCH_VIEWER_ROLES)),
  leadName: z.string(),
  advisorName: z.string().nullable(),
  unitName: z.string().nullable(),
  updatedAt: z.iso.datetime(),
});

const detail = z.object({
  id: z.uuid(),
  title: z.string(),
  summary: z.string(),
  question: z.string().nullable(),
  objective: z.string().nullable(),
  method: z.string().nullable(),
  status,
  myRoles: z.array(z.enum(RESEARCH_VIEWER_ROLES)),
  lead: student,
  advisor: person.nullable(),
  advisorCapacity: z.enum(["FULL", "CROWDED"]).nullable().meta({
    description:
      "Chỉ có với chủ nhiệm khi đề tài ở DRAFT. FULL: GVHD đã đủ số đề tài. CROWDED: GVHD đã nhận nhiều sinh viên hơn số suất còn lại.",
  }),
  unit: unit.nullable(),
  members: z
    .array(
      student.extend({ status: z.enum(RESEARCH_MEMBER_STATUSES), updatedAt: z.iso.datetime() }),
    )
    .meta({ description: "Chủ nhiệm thấy mọi lời mời; người khác chỉ thấy cộng sự ACCEPTED." }),
  decisions: z.array(
    z.object({
      id: z.uuid(),
      stage: z.enum(RESEARCH_DECISION_STAGES),
      approved: z.boolean(),
      reason: z.string().nullable(),
      actorName: z.string(),
      createdAt: z.iso.datetime(),
    }),
  ),
  report: z
    .object({
      note: z.string().nullable(),
      submitterName: z.string(),
      submittedAt: z.iso.datetime(),
    })
    .nullable(),
  acceptance: z
    .object({
      outcome,
      comment: z.string(),
      actorName: z.string(),
      decidedAt: z.iso.datetime(),
    })
    .nullable(),
  competitionLinks: z
    .array(
      z.object({
        teamId: z.uuid(),
        teamName: z.string(),
        competitionTitle: z.string(),
        direction: z.enum(RESEARCH_LINK_DIRECTIONS),
      }),
    )
    .meta({ description: "Chỉ gồm đội mà người gọi đang là thành viên (QT16)." }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type ResearchProjectListItem = z.infer<typeof listItem>;
export type ResearchProjectDetail = z.infer<typeof detail>;

export const listResearchProjectsEndpoint = defineEndpoint({
  operationId: "API-144",
  method: "get",
  path: "/api/v1/research-projects",
  tags,
  summary: "Danh sách đề tài theo quyền",
  description:
    "Đề tài mà người gọi là chủ nhiệm, cộng sự `ACCEPTED`, GVHD (đã từng gửi) hoặc cán bộ đơn vị chủ trì (GVHD đã từng đồng ý). Lời mời `PENDING` không cấp quyền xem. Lọc theo `status`, `role` và `teamId` (đề tài liên kết với đội mà người gọi đang là thành viên).",
  query: pageQuerySchema.extend({
    status: status.optional(),
    role: z.enum(RESEARCH_VIEWER_ROLES).optional(),
    teamId: z.uuid().optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách đề tài, mới cập nhật trước",
    schema: paginatedSchema(listItem),
  },
  errors: readErrors,
});

export const getResearchProjectEndpoint = defineEndpoint({
  operationId: "API-145",
  method: "get",
  path: "/api/v1/research-projects/{id}",
  tags,
  summary: "Xem hồ sơ đề tài",
  description:
    "Thuyết minh, thành viên, lịch sử xét duyệt, báo cáo, kết quả nghiệm thu và liên kết đội thi theo quyền. Người ngoài phạm vi, kể cả người có lời mời `PENDING`, nhận `404 NOT_FOUND`.",
  params,
  response: { status: 200, description: "Hồ sơ đề tài", schema: detail },
  errors: [...readErrors, "NOT_FOUND"],
});

export const downloadResearchReportEndpoint = defineEndpoint({
  operationId: "API-155",
  method: "get",
  path: "/api/v1/research-projects/{id}/report",
  tags,
  summary: "Tải báo cáo tổng kết",
  description:
    "Cùng phạm vi đọc với API-145, kiểm theo hồ sơ đề tài nguồn (QT16). Trả `404 NOT_FOUND` khi chưa nộp báo cáo hoặc ngoài phạm vi.",
  params,
  response: {
    status: 200,
    description: "Tệp đính kèm.",
    content: {
      "application/pdf": { schema: binary },
      "application/vnd.openxmlformats-officedocument.presentationml.presentation": {
        schema: binary,
      },
      "image/png": { schema: binary },
      "image/jpeg": { schema: binary },
    },
    headers: z.object({
      "Content-Disposition": z.string(),
      "X-Content-Type-Options": z.literal("nosniff"),
      "Cache-Control": z.literal("private, no-store"),
    }),
  },
  errors: [...readErrors, "NOT_FOUND"],
});

export const researchReadEndpoints = [
  listResearchProjectsEndpoint,
  getResearchProjectEndpoint,
  downloadResearchReportEndpoint,
] as const;
