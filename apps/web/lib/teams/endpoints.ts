// Hợp đồng OpenAPI + Zod cho nhóm API Tạo đội & Mã mời (U05, QT1, QT3, T-021):
// API-21 POST /api/v1/teams, API-22 GET /api/v1/teams/{teamId}, API-23 POST /api/v1/teams/{teamId}/invite-code.
import {
  TEAM_ELIGIBILITY_REASONS,
  TEAM_ELIGIBILITY_STATUSES,
  TEAM_INVITE_MAX_FAILED_PER_IP_PER_HOUR,
  TEAM_INVITE_MAX_FAILED_PER_USER_PER_HOUR,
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
  hasOfficialSubmission: z.boolean().meta({
    description: "Đội đã nộp bài chính thức ở vòng này; dùng để cảnh báo trước khi đổi thành viên.",
  }),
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

const createTeamBodySchema = z.object({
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
});

const createdTeamSchema = z.object({
  teamId: z.uuid(),
  status: z.enum(["RECRUITING", "ELIGIBLE"]),
  inviteCode: z.string().meta({ example: "7K9-M2P" }),
  inviteLink: z.string().meta({ example: "http://localhost:3000/teams/join?token=..." }),
  inviteExpiresAt: z.string().meta({ format: "date-time" }),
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
  body: createTeamBodySchema,
  response: {
    status: 201,
    description: "Đã tạo đội thi mới kèm mã mời và đường dẫn mời (trả một lần)",
    schema: createdTeamSchema,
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

export const createTeamFromContactEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/from-contacts",
  operationId: "API-68",
  summary: "Khởi tạo đội từ liên hệ đã định danh",
  description: [
    "Lập đội 2 người nguồn `FEED` từ kênh Bảng tin đang `REVEALED` trong một giao dịch: người gọi là Trưởng nhóm, người còn lại là thành viên và nhận thông báo; trạng thái đội tính theo QT3 (N07, QT1, QT3, QT5). Thành viên thứ ba trở đi mời qua API-23, API-24, API-25.",
    "Đội giữ liên kết tới kênh nguồn: hai người trong kênh mở lại lịch sử trao đổi từ Không gian đội (`sourceConnectionId` ở API-22). Tin nhắn không được sao chép và vẫn xóa sau 90 ngày (QT12).",
    "Kênh không tồn tại, không phải của người gọi, chưa hoặc không còn `REVEALED` đều trả `403 FORBIDDEN`. Một trong hai người đã có đội trả `409 ALREADY_IN_TEAM`; một tài khoản không còn ACTIVE, liên hệ chưa có định danh sinh viên hoặc trùng tên đội trả `409 CONFLICT`; cuộc thi có quy mô tối đa dưới 2 người trả `409 TEAM_FULL`.",
  ].join("\n\n"),
  tags: TEAM_TAGS,
  body: createTeamBodySchema.extend({
    connectionId: z.uuid().meta({ description: "Kênh Bảng tin đã REVEALED với liên hệ." }),
  }),
  response: {
    status: 201,
    description: "Đã lập đội 2 người kèm mã mời và đường dẫn mời (trả một lần)",
    schema: createdTeamSchema,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "STUDENT_IDENTITY_REQUIRED",
    "NOT_FOUND",
    "ALREADY_IN_TEAM",
    "TEAM_FULL",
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
      sourceConnectionId: z.uuid().nullable().meta({
        description:
          "Kênh Bảng tin đã sinh ra đội (API-68), dùng đọc lại lịch sử trao đổi qua API-65. Chỉ trả cho hai người trong kênh khi chưa chặn nhau; người khác nhận `null`.",
      }),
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

const joinTeamResponseSchema = z.object({
  teamId: z.uuid(),
  status: z.enum(TEAM_ELIGIBILITY_STATUSES),
});

export const joinTeamByCodeEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/join",
  operationId: "API-24",
  summary: "Gia nhập đội thi bằng mã mời Crockford Base32",
  description: [
    "Cho phép sinh viên đã có định danh hợp lệ (QT1) gia nhập đội thi bằng mã mời 6 ký tự dạng `XXX-XXX` (chuẩn hóa không phân biệt hoa thường, bỏ dấu cách và gạch ngang, đổi `O → 0`, `I/L → 1`), tính lại trạng thái liên trường QT3 trong cùng giao dịch khóa đội và thông báo Trưởng nhóm (U06, QT1, QT3, QT7).",
    `Giới hạn tần suất nhập mã sai bằng cửa sổ trượt trên Redis: tối đa ${TEAM_INVITE_MAX_FAILED_PER_USER_PER_HOUR} lần sai/giờ/tài khoản và ${TEAM_INVITE_MAX_FAILED_PER_IP_PER_HOUR} lần sai/giờ/IP; vượt ngưỡng trả \`429 RATE_LIMITED\` kèm \`retryAfterSeconds\` và header \`Retry-After\`.`,
  ].join("\n\n"),
  tags: TEAM_TAGS,
  body: z.object({
    inviteCode: z
      .string()
      .trim()
      .min(1, "Mã mời không được để trống.")
      .max(32, "Mã mời tối đa 32 ký tự.")
      .meta({
        description:
          "Mã mời Crockford Base32 (chấp nhận có dấu cách/gạch ngang, không phân biệt hoa thường).",
        example: "K7X-P3M",
      }),
  }),
  response: {
    status: 200,
    description: "Gia nhập đội thành công kèm trạng thái điều kiện QT3 mới của đội",
    schema: joinTeamResponseSchema,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "STUDENT_IDENTITY_REQUIRED",
    "INVITE_CODE_INVALID",
    "INVITE_CODE_EXPIRED",
    "TEAM_FULL",
    "ALREADY_IN_TEAM",
    "DEADLINE_PASSED",
    "RATE_LIMITED",
  ],
});

export const joinTeamByLinkEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/join-link",
  operationId: "API-25",
  summary: "Gia nhập đội thi bằng đường dẫn mời 128 bit",
  description: [
    "Cho phép sinh viên đã có định danh hợp lệ (QT1) gia nhập đội thi bằng token 128 bit trích từ đường dẫn mời `/teams/join?token=...` gửi qua request body (máy chủ chỉ băm SHA-256 để đối chiếu `invite_link_token_hash`, tuyệt đối không lưu hoặc ghi log raw token), tính lại trạng thái QT3 trong cùng giao dịch khóa đội (U06, QT1, QT3, QT7).",
    "Mọi token không tồn tại, đã hết hạn hoặc vừa bị Trưởng nhóm thay qua `API-23` đều trả thống nhất `409 INVITE_CODE_EXPIRED`.",
  ].join("\n\n"),
  tags: TEAM_TAGS,
  body: z.object({
    token: z
      .string()
      .trim()
      .min(1, "Token đường dẫn mời không được để trống.")
      .max(256, "Token đường dẫn mời không hợp lệ.")
      .meta({
        description:
          "Raw token 128 bit lấy từ tham số `token` của đường dẫn `/teams/join?token=...`.",
      }),
  }),
  response: {
    status: 200,
    description:
      "Gia nhập đội qua đường dẫn mời thành công kèm trạng thái điều kiện QT3 mới của đội",
    schema: joinTeamResponseSchema,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "STUDENT_IDENTITY_REQUIRED",
    "INVITE_CODE_EXPIRED",
    "TEAM_FULL",
    "ALREADY_IN_TEAM",
    "DEADLINE_PASSED",
  ],
});

export const removeTeamMemberEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/teams/{teamId}/members/{userId}",
  operationId: "API-26",
  summary: "Loại thành viên hoặc rời đội",
  description:
    "Trưởng nhóm được loại thành viên khác. Thành viên thường được tự rời đội. Trưởng nhóm phải chuyển giao trước khi tự rời; nếu đội chỉ còn Trưởng nhóm thì đội rút khỏi cuộc thi (`WITHDRAWN`), mã mời, tin tuyển và đơn đang chờ đóng theo. Lưu lịch sử thành viên và tính lại QT3 trong cùng giao dịch. Sau khi cổng nộp bài đóng, trả `409 DEADLINE_PASSED`.",
  tags: TEAM_TAGS,
  params: teamIdParamsSchema.extend({
    userId: z.uuid().meta({ description: "ID tài khoản thành viên cần loại hoặc tự rời." }),
  }),
  response: { status: 204, description: "Đã loại thành viên hoặc rời đội và tính lại QT3" },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_TEAM_LEADER",
    "NOT_FOUND",
    "DEADLINE_PASSED",
    "CONFLICT",
  ],
});

export const transferTeamLeaderEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/{teamId}/leader-transfer",
  operationId: "API-27",
  summary: "Chuyển giao Trưởng nhóm",
  description: [
    "Trưởng nhóm chuyển vai trò cho một thành viên khác đang hoạt động của cùng đội và trở thành thành viên thường trong cùng giao dịch.",
    "Nếu tài khoản người nhận đã bị đình chỉ hoặc ẩn danh hóa, trả `409 CONFLICT` và giữ nguyên Trưởng nhóm hiện tại. Sau khi cổng nộp bài đóng, trả `409 DEADLINE_PASSED`.",
  ].join("\n\n"),
  tags: TEAM_TAGS,
  params: teamIdParamsSchema,
  body: z.object({
    newLeaderUserId: z.uuid().meta({ description: "ID tài khoản Trưởng nhóm mới." }),
  }),
  response: {
    status: 200,
    description: "Đã chuyển giao vai trò Trưởng nhóm",
    schema: z.object({ teamId: z.uuid(), leaderUserId: z.uuid() }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_TEAM_LEADER",
    "NOT_FOUND",
    "DEADLINE_PASSED",
    "CONFLICT",
  ],
});
