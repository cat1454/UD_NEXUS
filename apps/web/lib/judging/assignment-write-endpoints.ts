import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const assignmentMode = z.enum(["AUTO", "MANUAL"]);
const assignmentInput = z.strictObject({
  submissionId: z.uuid(),
  judgeIds: z.array(z.uuid()).max(5),
});

export const createJudgeAssignmentsEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/rounds/{roundId}/judge-assignments",
  operationId: "API-98",
  summary: "Phân công Giám khảo cho bài dự thi",
  description:
    "AUTO nhận danh sách submissionId và yêu cầu judgeIds rỗng, tự chọn đúng hai Giám khảo hợp lệ cân bằng theo số phân công đang hoạt động. MANUAL thêm các cặp gửi lên, giữ nguyên phân công cũ; gửi lại cùng cặp là idempotent.",
  tags: ["Chấm điểm"],
  params: z.object({ roundId: z.uuid() }),
  body: z
    .strictObject({
      mode: assignmentMode,
      assignments: z.array(assignmentInput).min(1).max(100),
    })
    .superRefine((body, ctx) => {
      const seenSubmissions = new Set<string>();
      body.assignments.forEach((item, index) => {
        if (seenSubmissions.has(item.submissionId)) {
          ctx.addIssue({
            code: "custom",
            path: ["assignments", index, "submissionId"],
            message: "Duplicate submissionId",
          });
        }
        seenSubmissions.add(item.submissionId);
        if (new Set(item.judgeIds).size !== item.judgeIds.length) {
          ctx.addIssue({
            code: "custom",
            path: ["assignments", index, "judgeIds"],
            message: "Duplicate judgeId",
          });
        }
        if (body.mode === "AUTO" && item.judgeIds.length !== 0) {
          ctx.addIssue({
            code: "custom",
            path: ["assignments", index, "judgeIds"],
            message: "AUTO requires an empty judgeIds array",
          });
        }
        if (body.mode === "MANUAL" && item.judgeIds.length === 0) {
          ctx.addIssue({
            code: "custom",
            path: ["assignments", index, "judgeIds"],
            message: "MANUAL requires at least one judgeId",
          });
        }
      });
    }),
  response: {
    status: 201,
    description: "Các phân công đã tạo hoặc được giữ nguyên khi retry idempotent.",
    schema: z.object({
      data: z.array(
        z.object({
          submissionId: z.uuid(),
          judgeId: z.uuid(),
          assignmentId: z.uuid(),
          status: z.enum(["ASSIGNED", "IN_PROGRESS", "LOCKED"]),
        }),
      ),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "COI_CONFLICT",
    "MIN_JUDGES_REQUIRED",
  ],
});

export const replaceJudgeAssignmentEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/judge-assignments/{assignmentId}/replace",
  operationId: "API-99",
  summary: "Thay Giám khảo chưa khóa bảng điểm",
  description:
    "Thay phân công ASSIGNED hoặc IN_PROGRESS, cả trước và sau hạn chấm, bắt buộc có lý do; giữ nguyên lịch sử và điểm của phân công cũ. Phân công mới giữ hạn của phân công cũ.",
  tags: ["Chấm điểm"],
  params: z.object({ assignmentId: z.uuid() }),
  body: z.strictObject({ newJudgeId: z.uuid(), reason: z.string().trim().min(1).max(1000) }),
  response: {
    status: 200,
    description: "Phân công cũ được đánh dấu REPLACED và liên kết với phân công mới.",
    schema: z.object({
      assignmentId: z.uuid(),
      status: z.literal("REPLACED"),
      replacedById: z.uuid(),
      replacement: z.object({
        assignmentId: z.uuid(),
        judgeId: z.uuid(),
        status: z.literal("ASSIGNED"),
      }),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "COI_CONFLICT",
    "MIN_JUDGES_REQUIRED",
  ],
});

export const unlockJudgeScoreEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/scores/{scoreId}/unlock",
  operationId: "API-100",
  summary: "Mở khóa bảng điểm",
  description:
    "Mở score LOCKED trước khi kết quả vòng được công bố; kết quả STAGED vẫn cho phép mở khóa.",
  tags: ["Chấm điểm"],
  params: z.object({ scoreId: z.uuid() }),
  body: z.strictObject({ reason: z.string().trim().min(1).max(1000) }),
  response: {
    status: 200,
    description:
      "Điểm chuyển UNLOCKED và assignment trở lại IN_PROGRESS; giá trị điểm được giữ nguyên.",
    schema: z.object({
      scoreId: z.uuid(),
      status: z.literal("UNLOCKED"),
      assignmentId: z.uuid(),
      assignmentStatus: z.literal("IN_PROGRESS"),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "COI_CONFLICT",
    "RESULTS_ALREADY_PUBLISHED",
  ],
});
