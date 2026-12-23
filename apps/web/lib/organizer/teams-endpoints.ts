// Hợp đồng API-89 (giám sát đội) và API-90 (gửi nhắc hạn) của BTC (B03, QT3, T-072).
import { TEAM_MONITOR_GROUPS, paginatedSchema, pageQuerySchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["BTC - Đội thi"] as const;
const ACCESS_ERRORS = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND"] as const;

const groupEnum = z.enum(TEAM_MONITOR_GROUPS);

export const MONITOR_REMINDER_MESSAGE_MAX = 500;

const GROUP_DOC = [
  "Ba nhóm không chồng nhau, mỗi đội chưa rút lui thuộc đúng một nhóm theo thứ tự:",
  "1. `NOT_INTER_SCHOOL`: chưa đạt QT3 (sĩ số hoặc số trường), bất kể bài nộp.",
  "2. `SUBMITTED`: đạt QT3 và bài nộp của vòng là `SUBMITTED` hoặc `UNDER_REVIEW`.",
  "3. `DRAFT_NOT_SUBMITTED`: đạt QT3 nhưng chưa có bài nộp, còn `DRAFT` hoặc `LINK_FIX_REQUIRED`.",
  "Vòng lấy theo `roundId`, mặc định là vòng hiện tại của cuộc thi.",
].join("\n");

export const monitoredTeamSchema = z.object({
  teamId: z.uuid(),
  name: z.string(),
  teamStatus: z.string(),
  group: groupEnum,
  memberCount: z.number().int().min(0),
  universityCount: z.number().int().min(0),
  reasons: z.array(z.string()).meta({ description: "Lý do chưa đạt QT3; rỗng khi đạt." }),
  submissionId: z.uuid().nullable(),
  judging: z
    .object({ memberIds: z.array(z.uuid()), eligibility: z.record(z.string(), z.string()) })
    .optional(),
  submissionStatus: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export const listMonitoredTeamsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/competitions/{competitionId}/teams",
  operationId: "API-89",
  summary: "Giám sát đội theo nhóm trạng thái",
  description: GROUP_DOC,
  tags: TAGS,
  params: z.object({ competitionId: z.uuid() }),
  query: pageQuerySchema.extend({
    judging: z.literal("1").optional(),
    group: groupEnum.optional(),
    roundId: z.uuid().optional(),
    keyword: z.string().trim().min(1).max(100).optional(),
    sort: z
      .string()
      .regex(/^(name|createdAt),(asc|desc)$/, "Dạng name|createdAt,asc|desc.")
      .default("createdAt,desc"),
  }),
  response: {
    status: 200,
    description: "Trang đội thi theo nhóm",
    schema: paginatedSchema(monitoredTeamSchema),
  },
  errors: ACCESS_ERRORS,
});

/** Khoảng nghỉ giữa hai lượt nhắc cùng nhóm, cùng vòng (nhóm chốt 23/12/2026). */
export const REMINDER_COOLDOWN_MINUTES = 60;

export const sendRemindersEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions/{competitionId}/reminders",
  operationId: "API-90",
  summary: "Gửi nhắc hạn theo nhóm trạng thái",
  description: [
    "Gửi thông báo nhắc hạn nộp bài tới mọi thành viên còn trong các đội của nhóm đã chọn, qua Outbox NOTIFY (U12).",
    "Chỉ nhắc nộp khi vòng đang mở và còn hạn. Bài cần sửa liên kết dùng hạn sửa riêng.",
    "Bắt buộc header `Idempotency-Key` (UUID): gửi lại cùng khóa trong 24 giờ trả kết quả cũ, không gửi trùng.",
    `Mỗi nhóm của một vòng chỉ được nhắc một lần trong ${REMINDER_COOLDOWN_MINUTES} phút, tính chung cả Ban tổ chức; sớm hơn trả \`429 RATE_LIMITED\` kèm \`retryAfterSeconds\`. Lượt không có ai nhận không tính.`,
    GROUP_DOC,
  ].join("\n\n"),
  tags: TAGS,
  params: z.object({ competitionId: z.uuid() }),
  body: z.strictObject({
    group: groupEnum,
    roundId: z.uuid().optional(),
    message: z
      .string()
      .trim()
      .min(1)
      .max(MONITOR_REMINDER_MESSAGE_MAX)
      .refine((value) => !value.includes("\u0000"), "Nội dung không được chứa ký tự NUL.")
      .optional()
      .meta({ description: "Nội dung nhắc; bỏ trống thì dùng câu mặc định." }),
  }),
  response: {
    status: 202,
    description: "Đã xếp hàng gửi nhắc",
    schema: z.object({ recipientCount: z.number().int().min(0) }),
  },
  errors: [...ACCESS_ERRORS, "CSRF_INVALID", "CONFLICT", "RATE_LIMITED"],
});
