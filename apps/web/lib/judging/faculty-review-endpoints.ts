import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const facultyReviewStatus = z.enum(["CONFLICT", "CLEARED"]);
const reviewedMemberIds = z
  .array(z.uuid())
  .min(1)
  .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length);

export const reviewJudgeFacultyEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/organizer/competitions/{competitionId}/judges/{judgeId}/teams/{teamId}/faculty-review",
  operationId: "API-170",
  summary: "Rà soát COI theo khoa của đội",
  description:
    "Thành viên BTC còn hiệu lực xác nhận COI theo căn cứ từ đơn vị đào tạo. Không gửi thông tin nhận dạng cá nhân trong lý do hoặc căn cứ.",
  tags: ["Chấm điểm"],
  params: z.object({ competitionId: z.uuid(), judgeId: z.uuid(), teamId: z.uuid() }),
  body: z.strictObject({
    status: facultyReviewStatus,
    reason: z.string().trim().min(1).max(500),
    evidence: z.string().trim().min(1).max(500),
    reviewedMemberIds,
  }),
  response: {
    status: 200,
    description: "Kết quả rà soát đã lưu",
    schema: z.object({
      teamId: z.uuid(),
      status: facultyReviewStatus,
      reviewedAt: z.iso.datetime(),
      reviewedById: z.uuid(),
      reviewedMemberCount: z.number().int().nonnegative(),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "ACCOUNT_SUSPENDED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "VALIDATION_ERROR",
    "CONFLICT",
  ],
});
