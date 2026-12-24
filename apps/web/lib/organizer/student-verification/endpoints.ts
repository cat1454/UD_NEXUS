import {
  STUDENT_VERIFICATION_DECISIONS,
  TEAM_MEMBER_ROLES,
  pageQuerySchema,
  paginatedSchema,
  studentVerificationDecisionBodySchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const ORGANIZER_TAGS = ["Cổng Ban Tổ Chức"] as const;
const ACTIVE_TEAM_STATUSES = ["RECRUITING", "ELIGIBLE"] as const;

export const declaredUniversitySummarySchema = z.object({
  id: z.uuid(),
  code: z.string().meta({ example: "DUT" }),
  name: z.string().meta({ example: "Trường Đại học Bách khoa - Đại học Đà Nẵng" }),
});

export const unverifiedStudentTeamSummarySchema = z.object({
  id: z.uuid(),
  name: z.string().meta({ example: "Đà Nẵng Xanh" }),
  status: z.enum(ACTIVE_TEAM_STATUSES),
  memberRole: z.enum(TEAM_MEMBER_ROLES),
  joinedAt: z.string().meta({ format: "date-time" }),
});

export const unverifiedCompetitionStudentSchema = z
  .object({
    userId: z.uuid(),
    fullName: z.string().meta({ example: "Nguyễn Văn Minh" }),
    email: z.string().meta({ example: "minh.nguyen@gmail.com" }),
    studentCode: z.string().nullable().meta({ example: "102240001" }),
    verificationStatus: z.literal("UNVERIFIED"),
    universityId: z.uuid().nullable(),
    university: declaredUniversitySummarySchema.nullable(),
    team: unverifiedStudentTeamSummarySchema,
  })
  .meta({ id: "UnverifiedCompetitionStudent" });

export const studentVerificationResultSchema = z
  .object({
    userId: z.uuid(),
    competitionId: z.uuid(),
    teamId: z.uuid(),
    decision: z.enum(STUDENT_VERIFICATION_DECISIONS),
    verificationStatus: z.enum(["MANUALLY_VERIFIED", "UNVERIFIED"]),
    reason: z.string().nullable(),
    universityId: z.uuid().nullable(),
    university: declaredUniversitySummarySchema.nullable(),
    studentCode: z.string().nullable().meta({ example: "102240001" }),
    verifiedById: z.uuid().nullable(),
    verifiedAt: z.string().nullable().meta({ format: "date-time" }),
  })
  .meta({ id: "OrganizerStudentVerificationResult" });

export const listOrganizerUnverifiedStudentsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/competitions/{competitionId}/unverified-students",
  operationId: "API-105",
  summary: "Danh sách sinh viên chưa xác minh của cuộc thi",
  description: [
    "Liệt kê có phân trang các sinh viên dùng email cá nhân đang ở trạng thái `UNVERIFIED` và đang là thành viên hoạt động (`left_at IS NULL`, đội chưa `WITHDRAWN`) thuộc các đội của cuộc thi (B12, QT1).",
    "Chỉ thành viên Ban Tổ Chức (`LEAD` hoặc `COLLABORATOR`, chưa bị thu hồi) của đơn vị sở hữu cuộc thi mới được xem; Giám khảo/Cố vấn của cuộc thi nhận `403 FORBIDDEN`; người ngoài phạm vi đơn vị nhận `404 NOT_FOUND` để chống dò tài nguyên (QT2).",
  ].join("\n\n"),
  tags: ORGANIZER_TAGS,
  params: z.object({
    competitionId: z.uuid().meta({
      description: "Mã định danh cuộc thi (UUIDv7).",
    }),
  }),
  query: pageQuerySchema,
  response: {
    status: 200,
    description: "Danh sách sinh viên chưa xác minh thuộc các đội của cuộc thi",
    schema: paginatedSchema(unverifiedCompetitionStudentSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "UNIT_NOT_APPROVED", "NOT_FOUND"],
});

export const verifyOrganizerStudentEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/organizer/competitions/{competitionId}/students/{userId}/verification",
  operationId: "API-106",
  summary: "Xác minh sinh viên dùng email cá nhân",
  description: [
    "Cho phép thành viên Ban Tổ Chức (`LEAD` hoặc `COLLABORATOR`) của đơn vị sở hữu cuộc thi xác nhận (`VERIFY` → `MANUALLY_VERIFIED`) hoặc từ chối kèm lý do bắt buộc (`REJECT` → giữ `UNVERIFIED`) đối với sinh viên thuộc đội đang hoạt động của cuộc thi đó (B12, QT1, QT12). Thành viên BTC không được tự xác minh tài khoản của chính mình (`403 FORBIDDEN`).",
    "Nếu sinh viên không thuộc đội đang hoạt động của cuộc thi này hoặc người gọi không thuộc phạm vi cuộc thi, trả `404 NOT_FOUND` (Giám khảo/Cố vấn của cuộc thi nhận `403 FORBIDDEN`). Nếu cuộc thi đang ở `DRAFT` hoặc `ARCHIVED`, tài khoản sinh viên đã xác minh hoặc đang bị `SUSPENDED`, hoặc trường đã ngừng hoạt động, trả `409 CONFLICT`.",
    "Tuần tự hóa đồng thời theo `lockUserIdentityForUpdate` với `API-08`/`API-134` và ghi bản ghi chuỗi băm `audit_logs` tối thiểu hóa dữ liệu cá nhân (`STUDENT_VERIFIED` / `STUDENT_VERIFICATION_REJECTED`) trong cùng giao dịch CSDL. Sinh viên nhận thông báo kết quả trong ứng dụng, kèm tên cuộc thi và lý do khi bị từ chối (ADR-52).",
  ].join("\n\n"),
  tags: ORGANIZER_TAGS,
  params: z.object({
    competitionId: z.uuid().meta({
      description: "Mã định danh cuộc thi (UUIDv7).",
    }),
    userId: z.uuid().meta({
      description: "Mã định danh tài khoản sinh viên cần đối chiếu (UUIDv7).",
    }),
  }),
  body: studentVerificationDecisionBodySchema,
  response: {
    status: 200,
    description: "Kết quả đối chiếu định danh sinh viên",
    schema: studentVerificationResultSchema,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "UNIT_NOT_APPROVED",
    "NOT_FOUND",
    "CONFLICT",
  ],
});
