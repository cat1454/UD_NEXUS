// Hợp đồng OpenAPI + Zod cho nhóm API Soạn hồ sơ đa vòng, tự lưu, khóa trường & lịch sử phiên bản (U07, QT7, D14, T-055):
// API-28, API-167, API-29, API-30, API-31, API-32, API-33.
import {
  DRAFT_WRITABLE_SOURCES,
  SUBMISSION_LEGACY_DRAFT_MAX_BODY_BYTES,
  SUBMISSION_FIELD_KEY_MAX_LENGTH,
  SUBMISSION_FIELD_KEY_PATTERN,
  SUBMISSION_FIELD_LOCK_HEARTBEAT_SECONDS,
  SUBMISSION_FIELD_LOCK_TTL_SECONDS,
  SUBMISSION_FILE_SCAN_STATUSES,
  SUBMISSION_LINK_CHECK_STATUSES,
  SUBMISSION_LINK_URL_MAX_LENGTH,
  SUBMISSION_MAX_FIELDS,
  SUBMISSION_MAX_FIELD_VALUE_LENGTH,
  SUBMISSION_MAX_LINKS,
  SUBMISSION_STATUSES,
  SUBMISSION_PREFLIGHT_KEYS,
  SUBMISSION_VERSION_SOURCES,
  normalizeDraftLinkUrl,
  officialLinkCheckItemSchema,
  pageQuerySchema,
  paginatedSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const SUBMISSION_TAGS = ["Bài nộp"] as const;

const teamRoundParamsSchema = z.object({
  teamId: z.uuid().meta({ description: "Mã định danh UUIDv7 của đội thi." }),
  roundId: z.uuid().meta({ description: "Mã định danh UUIDv7 của vòng thi." }),
});

export const submissionIdParamsSchema = z.object({
  submissionId: z.uuid().meta({ description: "Mã định danh UUIDv7 của hồ sơ dự thi." }),
});

const fieldKeySchema = z
  .string()
  .min(1, "Khóa trường không được để trống.")
  .max(
    SUBMISSION_FIELD_KEY_MAX_LENGTH,
    `Khóa trường tối đa ${SUBMISSION_FIELD_KEY_MAX_LENGTH} ký tự.`,
  )
  .regex(
    SUBMISSION_FIELD_KEY_PATTERN,
    "Khóa trường bắt đầu bằng chữ/số và chỉ gồm chữ, số, _, ., - (không chứa khoảng trắng).",
  );

const positiveVersionParamSchema = z
  .union([z.number(), z.string().regex(/^\d+$/, "Số phiên bản phải là số nguyên dương.")])
  .pipe(
    z.coerce
      .number<string | number>()
      .int("Số phiên bản phải là số nguyên dương.")
      .min(1, "Số phiên bản tối thiểu là 1.")
      .max(1_000_000, "Số phiên bản vượt giới hạn."),
  )
  .meta({
    description: "Số thứ tự phiên bản cần khôi phục (>= 1).",
    example: 1,
    override: ({ jsonSchema }: { jsonSchema: Record<string, unknown> }) => {
      delete jsonSchema.anyOf;
      Object.assign(jsonSchema, { type: "integer", minimum: 1 });
    },
  });

const submissionLinkItemSchema = z.object({
  id: z.uuid(),
  fieldKey: z.string(),
  url: z.string(),
  host: z.string(),
  checkStatus: z.enum(SUBMISSION_LINK_CHECK_STATUSES),
  failureReason: z.string().nullable(),
  checkedAt: z.string().meta({ format: "date-time" }).nullable(),
});

const submissionFileItemSchema = z.object({
  id: z.uuid(),
  originalName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().min(1),
  scanStatus: z.enum(SUBMISSION_FILE_SCAN_STATUSES),
  uploadedById: z.uuid(),
  createdAt: z.string().meta({ format: "date-time" }),
});

const activeFieldLockSchema = z.object({
  fieldKey: z.string(),
  lockedByUserId: z.uuid(),
  lockedBy: z.string().meta({ description: "Tên hiển thị của thành viên đang giữ khóa trường." }),
  expiresAt: z.string().meta({ format: "date-time" }),
});

const submissionDetailSchema = z.object({
  submissionId: z.uuid(),
  status: z.enum(SUBMISSION_STATUSES),
  fields: z.record(z.string(), z.string()),
  links: z.array(submissionLinkItemSchema),
  files: z.array(submissionFileItemSchema),
  currentVersion: z.number().int().min(0),
  submittedVersion: z.number().int().min(1).nullable(),
  submittedAt: z.string().meta({ format: "date-time" }).nullable(),
  deadlineAt: z.string().meta({ format: "date-time" }),
  linkFixDeadline: z.string().meta({ format: "date-time" }).nullable(),
  linkFixLinks: z.array(officialLinkCheckItemSchema).optional(),
  fieldLocks: z.array(activeFieldLockSchema),
});

export const openRoundSubmissionEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/teams/{teamId}/rounds/{roundId}/submission",
  operationId: "API-28",
  summary: "Mở hồ sơ dự thi của vòng (chỉ đọc)",
  description: [
    "Trả trạng thái hiện tại của hồ sơ dự thi cho thành viên đang hoạt động của đội (`fields`, `links`, `files`, `currentVersion`, `deadlineAt` UTC và danh sách khóa trường `fieldLocks` trên Redis).",
    "Trong cửa sổ QT8, `linkFixLinks` liệt kê liên kết chính thức còn được sửa qua API-36. Các trường `fields` và `links` tiếp tục phản ánh bản nháp.",
    "Chỉ đọc, không ghi CSDL. Nếu vòng chưa có bản nháp, trả `404 NOT_FOUND` (client gọi `API-167` `POST /api/v1/teams/{teamId}/rounds/{roundId}/submission` để khởi tạo bản `DRAFT` idempotent trước khi soạn).",
  ].join("\n\n"),
  tags: SUBMISSION_TAGS,
  params: teamRoundParamsSchema,
  response: {
    status: 200,
    description: "Thông tin hồ sơ dự thi hiện tại của đội ở vòng",
    schema: submissionDetailSchema,
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_FOUND"],
});

export const initRoundSubmissionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/{teamId}/rounds/{roundId}/submission",
  operationId: "API-167",
  summary: "Khởi tạo bản nháp hồ sơ dự thi của vòng (idempotent)",
  description: [
    "Khởi tạo bản `DRAFT` cho cặp `(teamId, roundId)` hoặc trả nguyên bản ghi đã tồn tại nếu đội đã khởi tạo trước đó (idempotent khi nhiều thành viên mở cùng lúc).",
    "Trả `201` khi tạo mới (chỉ cho tạo mới khi `rounds.status = OPEN`, trước `rounds.submission_deadline`, đội chưa `WITHDRAWN` và chưa bị loại ở vòng trước theo B02); `200` khi bản ghi đã tồn tại.",
    "Với đội lập từ Phiên ghép đội (`source = DROP_SESSION`), lần khởi tạo hồ sơ đầu tiên tự nạp phiên bản 1 (`source = DROP_TAKEAWAY`) từ đề bài và các tin `USER` đã ghim đang hiển thị, không gắn cờ PII của phòng nguồn đã xác minh (`ONE_ON_ONE`, `TEAM_FORMED`, `created_team_id = team_id`) theo ADR-37 (N04, QT5, QT11). Tin đã bị kiểm duyệt ẩn bị loại; nếu tin đã dọn sau 90 ngày (D15) mà còn phòng thì chỉ nạp đề bài; nếu phòng đã xóa (`SET NULL`) hoặc thiếu liên kết ngược thì tạo bản `DRAFT` trống (`currentVersion = 0`), không fallback `project_summary` hay đọc `TakeawayCard` riêng tư.",
  ].join("\n\n"),
  tags: SUBMISSION_TAGS,
  params: teamRoundParamsSchema,
  response: {
    status: 201,
    description: "Đã khởi tạo bản nháp mới",
    schema: submissionDetailSchema,
  },
  alternateResponses: [
    {
      status: 200,
      description: "Hồ sơ của vòng đã tồn tại từ trước (idempotent)",
      schema: submissionDetailSchema,
    },
  ],
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_FOUND",
    "ROUND_NOT_OPEN",
    "DEADLINE_PASSED",
    "CONFLICT",
  ],
});

const draftLinkInputSchema = z.object({
  id: z.uuid().optional().meta({ description: "Mã tham chiếu tùy chọn phía client." }),
  fieldKey: fieldKeySchema,
  url: z
    .string()
    .trim()
    .min(1, "Đường dẫn không được để trống.")
    .max(
      SUBMISSION_LINK_URL_MAX_LENGTH,
      `Đường dẫn tối đa ${SUBMISSION_LINK_URL_MAX_LENGTH} ký tự.`,
    )
    .refine((value) => !value.includes("\u0000"), {
      message: "Đường dẫn tài liệu không được chứa ký tự NUL (\\u0000).",
    })
    .refine((value) => normalizeDraftLinkUrl(value) !== null, {
      message: "Đường dẫn tài liệu phải dùng giao thức https:// và có tên miền hợp lệ.",
    }),
});

export const saveSubmissionDraftEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/submissions/{submissionId}/draft",
  operationId: "API-29",
  summary: "Tự lưu hoặc lưu thủ công bản nháp hồ sơ",
  description: [
    "Lưu phiên bản nháp mới (`AUTOSAVE` mặc định hoặc `MANUAL`) khi `baseVersion` khớp `currentVersion`, đồng bộ liên kết nháp ở trạng thái `PENDING` (chờ kiểm tra SSRF ở `API-34`) và giữ nguyên bản chính thức theo D14.",
    "Thân tối đa 4 MiB, tổng 500.000 ký tự. Hồ sơ cũ trên 500.000 ký tự được gửi tối đa 13 MiB nếu giảm tổng ký tự. Khi đủ 50 LOCAL_RECOVERY hoặc 200 MANUAL, thao tác tạo thêm bản cùng loại trả 409 VERSION_LIMIT_REACHED, T-074 phải giữ bản cục bộ. Nếu còn chỗ và `baseVersion < currentVersion`, hệ thống **bảo toàn toàn bộ bản nháp của người gọi** thành một phiên bản `LOCAL_RECOVERY` mới mà không ghi đè bản hiện hành, rồi trả `409 VERSION_CONFLICT` kèm `{ currentVersion, recoveryVersion }`. Nếu sửa trường đang bị thành viên khác giữ khóa trên Redis, trả `423 FIELD_LOCKED`.",
  ].join("\n\n"),
  tags: SUBMISSION_TAGS,
  maxBodyBytes: SUBMISSION_LEGACY_DRAFT_MAX_BODY_BYTES,
  params: submissionIdParamsSchema,
  body: z
    .object({
      baseVersion: z.number().int().min(0).max(1_000_000).meta({
        description: "Số phiên bản mà người gọi đang dựa vào để soạn thảo (0 nếu chưa có).",
      }),
      fields: z
        .record(
          fieldKeySchema,
          z
            .string()
            .max(
              SUBMISSION_MAX_FIELD_VALUE_LENGTH,
              `Mỗi trường nội dung tối đa ${SUBMISSION_MAX_FIELD_VALUE_LENGTH} ký tự.`,
            )
            .refine((value) => !value.includes("\u0000"), {
              message: "Giá trị trường không được chứa ký tự NUL (\\u0000).",
            }),
        )
        .refine((obj) => Object.keys(obj).length <= SUBMISSION_MAX_FIELDS, {
          message: `Hồ sơ tối đa ${SUBMISSION_MAX_FIELDS} trường nội dung.`,
        }),
      links: z
        .array(draftLinkInputSchema)
        .max(SUBMISSION_MAX_LINKS, `Hồ sơ tối đa ${SUBMISSION_MAX_LINKS} đường dẫn tài liệu.`)
        .optional(),
      source: z.enum(DRAFT_WRITABLE_SOURCES).optional().meta({
        description: "Nguồn lưu (`AUTOSAVE` mặc định hoặc `MANUAL`).",
      }),
    })
    .superRefine((data, ctx) => {
      if (data.links === undefined) return;
      const seen = new Set<string>();
      for (const [idx, item] of data.links.entries()) {
        if (seen.has(item.fieldKey)) {
          ctx.addIssue({
            code: "custom",
            path: ["links", idx, "fieldKey"],
            message: `Trùng khóa đường dẫn "${item.fieldKey}".`,
          });
        }
        seen.add(item.fieldKey);
      }
    }),
  response: {
    status: 200,
    description: "Đã tạo phiên bản nháp mới thành công",
    schema: z.object({
      version: z.number().int().min(1),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_FOUND",
    "VERSION_LIMIT_REACHED",
    "VERSION_CONFLICT",
    "FIELD_LOCKED",
    "DEADLINE_PASSED",
    "ROUND_NOT_OPEN",
    "CONFLICT",
    "SERVICE_NOT_READY",
    "RATE_LIMITED",
  ],
});

export const acquireSubmissionFieldLockEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/submissions/{submissionId}/field-locks",
  operationId: "API-30",
  summary: "Giữ hoặc gia hạn khóa chỉnh sửa theo trường (TTL 60 giây)",
  description: [
    `Đặt khóa Redis có thời hạn ${SUBMISSION_FIELD_LOCK_TTL_SECONDS} giây cho cặp \`(submissionId, fieldKey)\`; người đang giữ khóa gọi lại định kỳ (mỗi ${SUBMISSION_FIELD_LOCK_HEARTBEAT_SECONDS} giây) để gia hạn idempotent.`,
    "Nếu thành viên khác đang giữ khóa, trả `423 FIELD_LOCKED` kèm `details: { fieldKey, lockedBy, lockedByUserId, expiresAt }`.",
  ].join("\n\n"),
  tags: SUBMISSION_TAGS,
  params: submissionIdParamsSchema,
  body: z.object({
    editorId: z.uuid().optional(),
    fieldKey: fieldKeySchema.meta({
      description: "Khóa trường muốn giữ quyền chỉnh sửa.",
      example: "problemStatement",
    }),
  }),
  response: {
    status: 200,
    description: "Đã cấp hoặc gia hạn khóa trường",
    schema: z.object({
      fieldKey: z.string(),
      expiresAt: z.string().meta({ format: "date-time" }),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_FOUND",
    "FIELD_LOCKED",
    "DEADLINE_PASSED",
    "ROUND_NOT_OPEN",
    "CONFLICT",
    "SERVICE_NOT_READY",
  ],
});

export const releaseSubmissionFieldLockEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/submissions/{submissionId}/field-locks/{fieldKey}",
  operationId: "API-31",
  summary: "Nhả khóa chỉnh sửa theo trường",
  description: [
    "Giải phóng khóa chỉnh sửa trên Redis của trường do chính người gọi đang giữ.",
    "Trả `404 NOT_FOUND` nếu khóa không tồn tại/đã hết hạn hoặc người gọi không thuộc đội; `403 FORBIDDEN` nếu khóa đang thuộc thành viên khác.",
  ].join("\n\n"),
  tags: SUBMISSION_TAGS,
  params: z.object({
    submissionId: z.uuid().meta({ description: "Mã định danh UUIDv7 của hồ sơ dự thi." }),
    fieldKey: fieldKeySchema.meta({ description: "Khóa trường cần nhả khóa." }),
  }),
  query: z.object({ editorId: z.uuid().optional() }),
  response: {
    status: 204,
    description: "Đã nhả khóa chỉnh sửa của tab",
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "NOT_FOUND",
    "SERVICE_NOT_READY",
  ],
});

const preflightSchema = z.object({
  passed: z.boolean(),
  checkedVersion: z.number().int().min(0).meta({ description: "Số phiên bản nháp đã kiểm tra." }),
  checks: z.array(
    z.object({
      key: z.enum(SUBMISSION_PREFLIGHT_KEYS),
      ok: z.boolean(),
      severity: z.enum(["BLOCKING", "WARNING"]),
      message: z.string(),
      hint: z.string(),
    }),
  ),
  links: z.array(
    z.object({
      id: z.uuid(),
      checkStatus: z.enum(SUBMISSION_LINK_CHECK_STATUSES),
      failureReason: z.string().nullable(),
      hint: z.string().nullable(),
    }),
  ),
});

export const submitResponseSchema = z.object({
  status: z.literal("SUBMITTED"),
  submittedVersion: z.number().int().min(1),
  submittedAt: z.iso.datetime(),
});

export const preflightSubmissionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/submissions/{submissionId}/preflight",
  operationId: "API-34",
  summary: "Chạy danh sách kiểm tra tiền nộp",
  description:
    "Thành viên đang hoạt động gửi X-CSRF-Token để kiểm tra quy mô, liên trường, tệp và quyền truy cập liên kết. MEMBER_VERIFIED chỉ cảnh báo. passed chỉ phản ánh checklist, không xác nhận quyền nộp, trạng thái vòng hay hạn nộp. Dùng checkedVersion khi Trưởng nhóm xác nhận nộp bản đã xem. Nếu bản nháp đổi trong lúc kiểm tra, tải lại rồi thử lại.",
  tags: SUBMISSION_TAGS,
  params: submissionIdParamsSchema,
  response: { status: 200, description: "Kết quả kiểm tra tiền nộp", schema: preflightSchema },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_FOUND",
    "CONFLICT",
    "RATE_LIMITED",
  ],
});

export const submitSubmissionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/submissions/{submissionId}/submit",
  operationId: "API-35",
  summary: "Nộp bài chính thức",
  description: [
    "Trưởng nhóm gửi X-CSRF-Token và X-Submission-Version (checkedVersion của API-34) để nộp bản nháp đã xem khi vòng đang mở và còn hạn theo giờ máy chủ. Nếu phiên bản hiện tại đã đổi, máy chủ trả 409 CONFLICT và giữ bản nộp trước. Mỗi lần thành công tạo phiên bản OFFICIAL bất biến.",
    "Nếu đã có bản nháp, số phiên bản hiện hành của API-28 và baseVersion của API-29 giữ nguyên khi nộp. submittedVersion là số phiên bản chính thức.",
    "Gửi lại cùng Idempotency-Key trong 24 giờ trả kết quả đã ghi nhận. Yêu cầu cùng khóa đang chạy hoặc bản nháp thay đổi trong khi kiểm tra có thể trả 409 CONFLICT.",
  ].join("\n\n"),
  tags: SUBMISSION_TAGS,
  params: submissionIdParamsSchema,
  headers: z.object({
    "Idempotency-Key": z.uuid().meta({ description: "UUID riêng cho mỗi lần nộp chính thức." }),
    "X-Submission-Version": z
      .string()
      .regex(/^(?:0|[1-9]\d{0,9})$/)
      .refine((value) => Number(value) <= 2_147_483_647, "Phiên bản phải là số nguyên hợp lệ.")
      .meta({
        description: "Số checkedVersion của bản nháp vừa được Trưởng nhóm xác nhận.",
        example: "3",
      }),
  }),
  response: {
    status: 200,
    description: "Thông tin phiên bản đã nộp",
    schema: submitResponseSchema,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_FOUND",
    "NOT_TEAM_LEADER",
    "DEADLINE_PASSED",
    "ROUND_NOT_OPEN",
    "INTER_SCHOOL_REQUIRED",
    "PREFLIGHT_FAILED",
    "CONFLICT",
    "RATE_LIMITED",
    "SERVICE_NOT_READY",
  ],
});

export const fixSubmissionLinkEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/submissions/{submissionId}/links/{linkId}",
  operationId: "API-36",
  summary: "Sửa liên kết lỗi của bài nộp chính thức",
  description:
    "Trưởng nhóm gửi X-CSRF-Token và đúng một trường url. Máy chủ kiểm tra URL mới ngay. Mỗi lần đạt tạo một phiên bản LINK_FIX, giữ nguyên các phần còn lại của manifest. Khi mọi liên kết đã được sửa, hồ sơ trở về SUBMITTED.",
  tags: SUBMISSION_TAGS,
  params: submissionIdParamsSchema.extend({ linkId: z.uuid() }),
  body: z
    .looseObject({
      url: z.string().trim().min(1).max(SUBMISSION_LINK_URL_MAX_LENGTH),
    })
    .meta({
      override: ({ jsonSchema }) => {
        jsonSchema.additionalProperties = false;
      },
    }),
  response: {
    status: 200,
    description: "Kết quả sửa liên kết chính thức",
    schema: z.object({
      status: z.enum(["LINK_FIX_REQUIRED", "SUBMITTED"]),
      submittedVersion: z.number().int().positive(),
      link: officialLinkCheckItemSchema,
      linkFixDeadline: z.iso.datetime().nullable(),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "NOT_FOUND",
    "NOT_TEAM_LEADER",
    "CONFLICT",
    "LINK_FIX_WINDOW_CLOSED",
    "LINK_NOT_PUBLIC",
    "LINK_DOMAIN_NOT_ALLOWED",
    "RATE_LIMITED",
  ],
});

const submissionVersionItemSchema = z.object({
  version: z.number().int().min(1),
  createdBy: z.object({
    id: z.uuid(),
    fullName: z.string(),
  }),
  createdAt: z.string().meta({ format: "date-time" }),
  source: z.enum(SUBMISSION_VERSION_SOURCES),
});

export const listSubmissionVersionsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/submissions/{submissionId}/versions",
  operationId: "API-32",
  summary: "Xem lịch sử phiên bản hồ sơ",
  description:
    "Trả danh sách phân trang các phiên bản đã lưu của hồ sơ (mới nhất trước), gồm cả phiên bản `LOCAL_RECOVERY`, `OFFICIAL`, `LINK_FIX` và `DROP_TAKEAWAY`.",
  tags: SUBMISSION_TAGS,
  params: submissionIdParamsSchema,
  query: pageQuerySchema,
  response: {
    status: 200,
    description: "Danh sách phiên bản hồ sơ phân trang",
    schema: paginatedSchema(submissionVersionItemSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_FOUND"],
});

export const restoreSubmissionVersionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/submissions/{submissionId}/versions/{version}/restore",
  operationId: "API-33",
  summary: "Khôi phục hồ sơ về nội dung một phiên bản cũ",
  description: [
    "Đọc nội dung `fields` và `links` của phiên bản `{version}` (kể cả `LOCAL_RECOVERY` hoặc `OFFICIAL`) và tạo một phiên bản `MANUAL` mới trên đỉnh lịch sử (không ghi đè hay sửa phiên bản cũ và giữ nguyên `submittedVersionNo` theo D14). Khi đủ 200 MANUAL, trả 409 VERSION_LIMIT_REACHED, giữ nguyên lịch sử và bản cục bộ.",
    "Nếu quá hạn nộp trả `409 DEADLINE_PASSED`; nếu khôi phục đụng trường đang bị thành viên khác giữ khóa trả `423 FIELD_LOCKED`.",
  ].join("\n\n"),
  tags: SUBMISSION_TAGS,
  params: z.object({
    submissionId: z.uuid().meta({ description: "Mã định danh UUIDv7 của hồ sơ dự thi." }),
    version: positiveVersionParamSchema,
  }),
  response: {
    status: 200,
    description: "Đã khôi phục thành phiên bản mới",
    schema: z.object({
      version: z.number().int().min(1),
      restoredFromVersion: z.number().int().min(1),
      status: z.enum(SUBMISSION_STATUSES),
      fields: z.record(z.string(), z.string()),
      links: z.array(submissionLinkItemSchema),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "NOT_FOUND",
    "FIELD_LOCKED",
    "DEADLINE_PASSED",
    "ROUND_NOT_OPEN",
    "VERSION_LIMIT_REACHED",
    "CONFLICT",
    "SERVICE_NOT_READY",
    "RATE_LIMITED",
  ],
});
