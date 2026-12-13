// Hợp đồng OpenAPI + Zod cho nhóm API Tạo đội & Mã mời (U05, QT1, QT3, T-021):
// API-21 POST /api/v1/teams, API-22 GET /api/v1/teams/{teamId}, API-23 POST /api/v1/teams/{teamId}/invite-code.
import {
  TEAM_ELIGIBILITY_REASONS,
  TEAM_ELIGIBILITY_STATUSES,
  TEAM_MEMBER_ROLES,
  TEAM_NAME_MAX_LENGTH,
  TEAM_SOURCES,
  TEAM_STATUSES,
  VERIFICATION_STATUSES,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TEAM_TAGS = ["Đội thi"] as const;

const teamIdParamsSchema = z.object({
  teamId: z.uuid().meta({ description: "Mã định danh UUIDv7 của đội thi." }),
});

const teamEligibilitySchema = z.object({
  eligible: z.boolean(),
  status: z.enum(TEAM_ELIGIBILITY_STATUSES),
  memberCount: z.number().int().min(0),
  universityCount: z.number().int().min(0),
  teamSizeOk: z.boolean(),
  interSchoolOk: z.boolean(),
  hasOpenSlot: z.boolean(),
  reasons: z.array(z.enum(TEAM_ELIGIBILITY_REASONS)),
});

const teamMemberItemSchema = z.object({
  userId: z.uuid(),
  fullName: z.string(),
  role: z.enum(TEAM_MEMBER_ROLES),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  university: z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
  }),
  joinedAt: z.string().meta({ format: "date-time" }),
});

const teamCurrentRoundSchema = z.object({
  id: z.uuid(),
  seq: z.number().int().min(1),
  name: z.string(),
  status: z.string(),
  opensAt: z.string().meta({ format: "date-time" }),
  submissionDeadline: z.string().meta({ format: "date-time" }),
});

const leaderInviteSummarySchema = z.object({
  code: z
    .string()
    .meta({ description: "Mã mời Crockford Base32 dạng XXX-XXX.", example: "7K9-M2P" }),
  expiresAt: z.string().meta({ format: "date-time" }),
  isExpired: z.boolean(),
  hasInviteLink: z.boolean().meta({
    description:
      "Cho biết đội đang có đường dẫn mời hiệu lực (không trả raw token ở GET vì chỉ lưu SHA-256 hash; gọi API-23 để tạo đường dẫn mới).",
  }),
});

export const createTeamEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams",
  operationId: "API-21",
  summary: "Tạo đội thi mới",
  description: [
    "Tạo đội thi mới trong một cuộc thi đang `PUBLISHED`, còn hạn đăng ký (`now <= registrationDeadline`), và có vòng thi đang `OPEN` (chưa quá `submissionDeadline`) hoặc vòng 1 đang `UPCOMING`; gắn người tạo làm Trưởng nhóm (`LEADER`), sinh mã mời Crockford Base32 (`XXX-XXX`) và đường dẫn mời 128 bit (chỉ lưu SHA-256 hash) trong cùng một giao dịch (U05, QT1, QT3).",
    "Trả `403 STUDENT_IDENTITY_REQUIRED` nếu tài khoản chưa có định danh trường hợp lệ; `409 ALREADY_IN_TEAM` nếu đã thuộc một đội khác trong cùng cuộc thi; `409 ROUND_NOT_OPEN` nếu quá hạn đăng ký hoặc cuộc thi/vòng thi không cho phép tạo đội.",
  ].join("\n\n"),
  tags: TEAM_TAGS,
  body: z.object({
    competitionId: z.uuid().meta({ description: "Mã định danh cuộc thi muốn lập đội." }),
    name: z
      .string()
      .trim()
      .min(1, "Tên đội không được để trống.")
      .max(TEAM_NAME_MAX_LENGTH, `Tên đội tối đa ${TEAM_NAME_MAX_LENGTH} ký tự.`)
      .meta({
        description: "Tên đội thi (duy nhất không phân biệt hoa thường trong cuộc thi).",
        example: "Đội Bách Kinh VKU",
      }),
  }),
  response: {
    status: 201,
    description: "Đã tạo đội thi mới kèm mã mời và đường dẫn mời (trả một lần)",
    schema: z.object({
      teamId: z.uuid(),
      status: z.enum(["RECRUITING", "ELIGIBLE"]),
      inviteCode: z.string().meta({ example: "7K9-M2P" }),
      inviteLink: z.string().meta({ example: "http://localhost:3000/teams/join?token=..." }),
      inviteExpiresAt: z.string().meta({ format: "date-time" }),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "STUDENT_IDENTITY_REQUIRED",
    "NOT_FOUND",
    "ALREADY_IN_TEAM",
    "ROUND_NOT_OPEN",
    "CONFLICT",
  ],
});

export const getTeamSpaceEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/teams/{teamId}",
  operationId: "API-22",
  summary: "Xem Không gian đội thi",
  description: [
    "Trả thông tin Không gian đội thi dành cho thành viên đang hoạt động của đội: danh sách thành viên kèm trường, trạng thái điều kiện quy mô & liên trường QT3, nguồn hình thành, vòng thi hiện tại và mã mời (chỉ Trưởng nhóm thấy; không khôi phục raw token đường dẫn mời từ hash).",
    "Chống IDOR: người không thuộc đội hoặc đã rời đội nhận `404 NOT_FOUND`.",
  ].join("\n\n"),
  tags: TEAM_TAGS,
  params: teamIdParamsSchema,
  response: {
    status: 200,
    description: "Thông tin Không gian đội thi",
    schema: z.object({
      teamId: z.uuid(),
      name: z.string(),
      status: z.enum(TEAM_STATUSES),
      source: z.enum(TEAM_SOURCES),
      neededAxis: z.string().nullable(),
      projectSummary: z.string().nullable(),
      myRole: z.enum(TEAM_MEMBER_ROLES),
      competition: z.object({
        id: z.uuid(),
        slug: z.string(),
        title: z.string(),
        status: z.string(),
        registrationDeadline: z.string().meta({ format: "date-time" }),
        minTeamSize: z.number().int().min(1),
        maxTeamSize: z.number().int().min(1),
        minUniversities: z.number().int().min(1),
      }),
      eligibility: teamEligibilitySchema,
      currentRound: teamCurrentRoundSchema.nullable(),
      members: z.array(teamMemberItemSchema),
      invite: leaderInviteSummarySchema.nullable(),
    }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_FOUND"],
});

export const regenerateTeamInviteCodeEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/{teamId}/invite-code",
  operationId: "API-23",
  summary: "Tạo lại mã mời và đường dẫn mời của đội",
  description: [
    "Chỉ Trưởng nhóm đang hoạt động được tạo lại mã mời Crockford Base32 (`XXX-XXX`) và đường dẫn mời 128 bit mới trong cùng giao dịch; mã cũ và token cũ hết hiệu lực ngay lập tức (U05, QT3).",
    "Chống IDOR: người ngoài đội nhận `404 NOT_FOUND`; thành viên không phải Trưởng nhóm nhận `403 NOT_TEAM_LEADER`; đội đã đủ `maxTeamSize` nhận `409 TEAM_FULL`.",
  ].join("\n\n"),
  tags: TEAM_TAGS,
  params: teamIdParamsSchema,
  response: {
    status: 201,
    description: "Đã tạo lại mã mời và đường dẫn mời mới; mã cũ hết hiệu lực ngay",
    schema: z.object({
      teamId: z.uuid(),
      inviteCode: z.string().meta({ example: "8P2-Q4R" }),
      inviteLink: z.string().meta({ example: "http://localhost:3000/teams/join?token=..." }),
      inviteExpiresAt: z.string().meta({ format: "date-time" }),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_TEAM_LEADER",
    "NOT_FOUND",
    "TEAM_FULL",
    "CONFLICT",
  ],
});
