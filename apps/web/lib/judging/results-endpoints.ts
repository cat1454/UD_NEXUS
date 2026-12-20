import { COMPETITION_RESULT_OUTCOMES } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const basePath = "/api/v1/organizer/rounds/{roundId}";
const params = z.object({ roundId: z.uuid().toLowerCase() });
const teamId = z.uuid().toLowerCase();
const outcome = z.enum(COMPETITION_RESULT_OUTCOMES);
const teamIds = z.array(teamId).min(2);
const noNullCharacter = (value: string) => !value.includes("\u0000");
const noNullMessage = "Không được chứa ký tự U+0000.";
const resultInput = z
  .strictObject({
    teamId,
    outcome,
    awardTitle: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine(noNullCharacter, noNullMessage)
      .nullable()
      .optional(),
    publicSummary: z.string().trim().refine(noNullCharacter, noNullMessage).nullable().optional(),
    councilComment: z.string().trim().refine(noNullCharacter, noNullMessage).nullable().optional(),
  })
  .refine((row) => row.outcome !== "AWARDED" || Boolean(row.awardTitle), {
    path: ["awardTitle"],
    message: "Nhập tên giải cho đội đạt giải.",
  });

const resultBody = z.strictObject({
  results: z.array(resultInput).min(1),
  tieDecisions: z.array(
    z.strictObject({
      teamIds,
      orderedTeamIds: teamIds,
      reason: z.string().trim().min(1).max(1000).refine(noNullCharacter, noNullMessage),
    }),
  ),
});

const publicResult = z.object({
  teamId: z.uuid(),
  teamName: z.string(),
  outcome: z.enum(["AWARDED", "ADVANCED"]),
  awardTitle: z.string().nullable(),
  publicSummary: z.string().nullable(),
});

const privateResult = z.object({
  resultId: z.uuid(),
  teamId: z.uuid(),
  teamName: z.string(),
  outcome,
  awardTitle: z.string().nullable(),
  councilComment: z.string().nullable(),
});

const tags = ["Chấm điểm"];

export const listRoundRankingsEndpoint = defineEndpoint({
  method: "get",
  path: `${basePath}/rankings`,
  operationId: "API-101",
  summary: "Bảng xếp hạng tạm",
  description:
    "So sánh điểm trung bình chính xác, rồi so từng tiêu chí theo thứ tự ưu tiên. Các đội vẫn đồng điểm có cùng hạng tạm và cần quyết định của BTC.",
  tags,
  params,
  response: {
    status: 200,
    description: "Bảng xếp hạng và các nhóm vẫn đồng điểm.",
    schema: z.object({
      data: z.array(
        z.object({
          teamId: z.uuid(),
          teamName: z.string(),
          averageScore: z.number().min(1).max(10),
          rank: z.number().int().positive(),
          tieNeedsDecision: z.boolean(),
        }),
      ),
      tieGroups: z.array(
        z.object({ rank: z.number().int().positive(), teamIds: z.array(z.uuid()) }),
      ),
    }),
  },
  errors: ["VALIDATION_ERROR", "UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND", "SCORING_INCOMPLETE"],
});

export const saveRoundDraftResultsEndpoint = defineEndpoint({
  method: "put",
  path: `${basePath}/results`,
  operationId: "API-102",
  summary: "Lưu Kết quả Dự thảo",
  description:
    "Lưu kết quả cho toàn bộ đội có bài hợp lệ. Quyết định phá hòa của BTC và kết quả STAGED được lưu cùng giao dịch. Các trường văn bản không được chứa ký tự U+0000.",
  tags,
  params,
  body: resultBody,
  response: {
    status: 200,
    description: "Kết quả dự thảo đã lưu.",
    schema: z.object({
      data: z.array(
        privateResult.omit({ teamName: true }).extend({
          status: z.literal("STAGED"),
          publicSummary: z.string().nullable(),
          averageScore: z.number().min(1).max(10),
          internalRank: z.number().int().positive(),
          tieBreakNote: z.string().nullable(),
        }),
      ),
    }),
  },
  errors: [
    "VALIDATION_ERROR",
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "FORBIDDEN",
    "NOT_FOUND",
    "SCORING_INCOMPLETE",
    "CONFLICT",
    "RESULTS_ALREADY_PUBLISHED",
  ],
});

export const previewRoundDraftResultsEndpoint = defineEndpoint({
  method: "get",
  path: `${basePath}/results/preview`,
  operationId: "API-103",
  summary: "Xem trước hai lớp công bố",
  description: "Chỉ BTC của đơn vị được xem nội dung bản dự thảo đã lưu.",
  tags,
  params,
  response: {
    status: 200,
    description: "Lớp công khai và lớp bảo mật theo đội của bản dự thảo.",
    schema: z.object({
      stale: z.boolean(),
      publishAt: z.iso.datetime().nullable(),
      publishedAt: z.iso.datetime().nullable(),
      publicLayer: z.array(publicResult),
      privateLayer: z.array(privateResult),
    }),
  },
  errors: ["VALIDATION_ERROR", "UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND"],
});
