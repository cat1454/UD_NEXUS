import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const assignmentStatus = z.enum(["ASSIGNED", "IN_PROGRESS", "LOCKED"]);
const scoreStatus = z.enum(["DRAFT", "UNLOCKED", "LOCKED"]);
const scoreItemSchema = z.object({
  criterionId: z.uuid(),
  value: z.number().min(1).max(10).multipleOf(0.1),
  comment: z.string().nullable(),
});

export const listJudgeAssignmentsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/judge/assignments",
  operationId: "API-110",
  summary: "Danh sách bài được phân công",
  description:
    "Chỉ trả các phân công hiện hành của Giám khảo gọi API; linkWarning được tính từ kết quả kiểm tra liên kết của đúng phiên bản chính thức.",
  tags: ["Chấm điểm"],
  query: pageQuerySchema.extend({
    competitionId: z.uuid().optional(),
    roundId: z.uuid().optional(),
    status: assignmentStatus.optional(),
  }),
  response: {
    status: 200,
    description: "Danh sách phân công của Giám khảo kèm phân trang.",
    schema: paginatedSchema(
      z.object({
        assignmentId: z.uuid(),
        competitionId: z.uuid(),
        competitionName: z.string(),
        roundId: z.uuid(),
        roundName: z.string(),
        submissionId: z.uuid(),
        teamName: z.string(),
        assignmentStatus,
        scoreStatus: scoreStatus.nullable(),
        judgingDeadlineAt: z.iso.datetime().nullable(),
        linkWarning: z.boolean(),
      }),
    ),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN", "NOT_FOUND", "VALIDATION_ERROR"],
});

export const getJudgeAssignmentEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/judge/assignments/{assignmentId}",
  operationId: "API-111",
  summary: "Mở bài dự thi để chấm",
  description:
    "Đọc manifest của phiên bản OFFICIAL/LINK_FIX đã nộp, rubric và score. Chỉ đọc khi round JUDGING và submission UNDER_REVIEW, hoặc round DONE với score và assignment LOCKED. File chỉ trả metadata, không lộ object key hay URL lưu trữ.",
  tags: ["Chấm điểm"],
  params: z.object({ assignmentId: z.uuid().transform((value) => value.toLowerCase()) }),
  response: {
    status: 200,
    description: "Thông tin bài chấm theo đúng phiên bản nộp chính thức.",
    schema: z.object({
      assignmentId: z.uuid(),
      assignmentStatus,
      competitionId: z.uuid(),
      round: z.object({
        roundId: z.uuid(),
        name: z.string(),
        status: z.enum(["JUDGING", "DONE"]),
        judgingDeadlineAt: z.iso.datetime().nullable(),
      }),
      submission: z.object({
        submissionId: z.uuid(),
        submittedVersionNo: z.number().int().positive(),
        submittedAt: z.iso.datetime(),
        fields: z.record(z.string(), z.string()),
        links: z.array(
          z.object({
            linkId: z.uuid(),
            fieldKey: z.string(),
            url: z.string(),
            checkStatus: z.enum(["PUBLIC_OK", "PRIVATE", "BLOCKED_DOMAIN", "UNREACHABLE"]),
            failureReason: z.string().nullable(),
          }),
        ),
        files: z.array(
          z.object({
            fileId: z.uuid(),
            originalName: z.string(),
            mimeType: z.string(),
            sizeBytes: z.number().int().positive(),
            scanStatus: z.literal("CLEAN"),
          }),
        ),
      }),
      rubric: z.array(
        z.object({
          criterionId: z.uuid(),
          name: z.string(),
          description: z.string().nullable(),
          tieBreakPriority: z.number().int(),
        }),
      ),
      score: z
        .object({
          scoreId: z.uuid(),
          status: scoreStatus,
          items: z.array(scoreItemSchema),
          overallComment: z.string().nullable(),
          average: z.number().min(1).max(10).nullable(),
          lockedAt: z.iso.datetime().nullable(),
        })
        .nullable(),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "NOT_FOUND",
    "CONFLICT",
    "COI_CONFLICT",
    "RESULTS_ALREADY_PUBLISHED",
  ],
});

export const saveJudgeScoreEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/judge/assignments/{assignmentId}/score",
  operationId: "API-112",
  summary: "Lưu bản nháp điểm",
  description:
    "Thay toàn bộ score_items bằng items gửi lên; có thể lưu thiếu tiêu chí. API-100 mở khóa để sửa sẽ giữ score UNLOCKED cho đến khi API-113 khóa lại.",
  tags: ["Chấm điểm"],
  params: z.object({ assignmentId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: z
    .strictObject({
      items: z.array(scoreItemSchema).max(5),
      overallComment: z.string().nullable(),
    })
    .superRefine((body, ctx) => {
      const seen = new Set<string>();
      body.items.forEach((item, index) => {
        const id = item.criterionId.toLowerCase();
        if (seen.has(id)) {
          ctx.addIssue({
            code: "custom",
            path: ["items", index, "criterionId"],
            message: "Duplicate criterionId",
          });
        }
        seen.add(id);
      });
    }),
  response: {
    status: 200,
    description: "Bản nháp đã được thay thế trong giao dịch.",
    schema: z.object({
      scoreId: z.uuid(),
      revision: z.string().length(64),
      status: z.enum(["DRAFT", "UNLOCKED"]),
      assignmentId: z.uuid(),
      assignmentStatus: z.literal("IN_PROGRESS"),
      items: z.array(scoreItemSchema),
      overallComment: z.string().nullable(),
      average: z.number().min(1).max(10).nullable(),
      lockedAt: z.iso.datetime().nullable(),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "NOT_FOUND",
    "VALIDATION_ERROR",
    "COI_CONFLICT",
    "SCORE_LOCKED",
    "CONFLICT",
    "RESULTS_ALREADY_PUBLISHED",
  ],
});

export const lockJudgeScoreEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/judge/assignments/{assignmentId}/score/lock",
  operationId: "API-113",
  headers: z.object({
    "x-score-revision": z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  }),
  summary: "Xác nhận và khóa điểm",
  description:
    "Yêu cầu đủ đúng rubric hiện hành; tính trung bình cộng không trọng số hai chữ số và khóa score cùng assignment trong một giao dịch.",
  tags: ["Chấm điểm"],
  params: z.object({ assignmentId: z.uuid().transform((value) => value.toLowerCase()) }),
  response: {
    status: 200,
    description: "Score và assignment đã khóa.",
    schema: z.object({
      scoreId: z.uuid(),
      status: z.literal("LOCKED"),
      assignmentId: z.uuid(),
      assignmentStatus: z.literal("LOCKED"),
      average: z.number().min(1).max(10),
      lockedAt: z.iso.datetime(),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "NOT_FOUND",
    "VALIDATION_ERROR",
    "COI_CONFLICT",
    "SCORE_LOCKED",
    "CONFLICT",
    "RESULTS_ALREADY_PUBLISHED",
  ],
});
