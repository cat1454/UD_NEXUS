// API-174 (T-368, U07, U08): hạn nộp bài sắp tới của các đội người dùng đang tham gia, cho cột Hạn chót.
import { SUBMISSION_DEADLINE_STATES, SUBMISSION_DEADLINES_MAX } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";
import { competitionAppearanceSchema } from "@/lib/competitions/appearance";

const DEFAULT_LIMIT = 5;

export const submissionDeadlineItemSchema = z.object({
  teamId: z.uuid(),
  teamName: z.string(),
  competitionId: z.uuid(),
  competitionTitle: z.string(),
  competitionBannerUrl: z.string().nullable(),
  competitionAppearance: competitionAppearanceSchema,
  roundId: z.uuid(),
  roundName: z.string(),
  submissionDeadline: z.iso.datetime(),
  state: z.enum(SUBMISSION_DEADLINE_STATES),
});

export const listMySubmissionDeadlinesEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/me/submission-deadlines",
  operationId: "API-174",
  summary: "Hạn nộp bài sắp tới của các đội tôi tham gia",
  description:
    "Chỉ vòng đang mở còn hạn mà đội được dự (từ vòng 2 cần kết quả ADVANCED đã công bố ở vòng trước), sắp theo hạn gần nhất. Không gồm đội đã rút hay đội đã rời.",
  tags: ["Bài nộp"],
  query: z.object({
    limit: z.coerce.number().int().min(1).max(SUBMISSION_DEADLINES_MAX).default(DEFAULT_LIMIT),
  }),
  response: {
    status: 200,
    description: "Danh sách hạn nộp, có thể rỗng",
    schema: z.object({ data: z.array(submissionDeadlineItemSchema) }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "VALIDATION_ERROR"],
});
