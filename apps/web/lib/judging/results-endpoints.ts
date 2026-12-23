import {
  COMPETITION_RESULT_MEDALS,
  COMPETITION_RESULT_OUTCOMES,
  RANKED_AWARD_TITLES,
  rankedAwardFromTitle,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const basePath = "/api/v1/organizer/rounds/{roundId}";
const params = z.object({ roundId: z.uuid().toLowerCase() });
const teamId = z.uuid().toLowerCase();
const outcome = z.enum(COMPETITION_RESULT_OUTCOMES);
const medal = z.enum(COMPETITION_RESULT_MEDALS).nullable().meta({
  description:
    "Giải xếp hạng: GOLD là Giải Nhất, SILVER là Giải Nhì, BRONZE là Giải Ba; `null` là giải khác",
});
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
    medal: medal.optional(),
    publicSummary: z.string().trim().refine(noNullCharacter, noNullMessage).nullable().optional(),
    councilComment: z.string().trim().refine(noNullCharacter, noNullMessage).nullable().optional(),
  })
  .refine((row) => row.outcome !== "AWARDED" || Boolean(row.medal ?? row.awardTitle), {
    path: ["awardTitle"],
    message: "Chọn giải Nhất, Nhì, Ba hoặc nhập tên giải khác cho đội đạt giải.",
  })
  // Một giải chỉ có một tên: tên tự gõ không được trùng hoặc lệch với giải Nhất, Nhì, Ba.
  .refine(
    (row) => !row.medal || !row.awardTitle || row.awardTitle === RANKED_AWARD_TITLES[row.medal],
    { path: ["awardTitle"], message: "Giải Nhất, Nhì, Ba dùng tên chuẩn, không đặt tên riêng." },
  )
  .refine((row) => Boolean(row.medal) || !row.awardTitle || !rankedAwardFromTitle(row.awardTitle), {
    path: ["medal"],
    message: "Chọn giải Nhất, Nhì, Ba bằng medal thay vì tự gõ tên.",
  })
  .refine((row) => row.outcome === "AWARDED" || !row.medal, {
    path: ["medal"],
    message: "Chỉ đội đạt giải mới có mức giải.",
  });

export const councilSummary = z.object({
  state: z.string(),
  version: z.number().int(),
  final: z.boolean(),
  chairId: z.uuid().nullable(),
  reason: z.string().nullable(),
  returnReason: z.string().nullable(),
  scheduledAt: z.string().nullable(),
  publishedAt: z.string().nullable().optional(),
  valid: z.boolean(),
});
const resultBody = z.strictObject({
  councilVersion: z.number().int().nonnegative().optional(),
  councilReason: z
    .string()
    .trim()
    .max(2000)
    .refine(noNullCharacter, noNullMessage)
    .nullable()
    .optional(),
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
  medal,
  publicSummary: z.string().nullable(),
});

const privateResult = z.object({
  resultId: z.uuid(),
  teamId: z.uuid(),
  teamName: z.string(),
  outcome,
  awardTitle: z.string().nullable(),
  medal,
  councilComment: z.string().nullable(),
});

const tags = ["Chấm điểm"];

export const listRoundRankingsEndpoint = defineEndpoint({
  method: "get",
  path: `${basePath}/rankings`,
  operationId: "API-101",
  summary: "Bảng xếp hạng tạm",
  description:
    "So sánh điểm trung bình chính xác, rồi so từng tiêu chí theo thứ tự ưu tiên. Các đội vẫn đồng điểm có cùng hạng tạm và cần BTC ghi nhận quyết định phá hòa.",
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
      council: councilSummary.optional(),
      tieGroups: z.array(
        z.object({
          rank: z.number().int().positive(),
          teamIds: z.array(z.uuid()),
          orderedTeamIds: z.array(z.uuid()).optional(),
          reason: z.string().optional(),
        }),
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
    "Lưu kết quả STAGED và quyết định phá hòa cùng giao dịch cho toàn bộ đội có bài hợp lệ. Các trường văn bản không được chứa ký tự U+0000. " +
    "Khi áp dụng Hội đồng, gửi councilVersion. Vòng trung gian cần ít nhất một đội ADVANCED, vòng cuối chỉ xét AWARDED. Giải Nhất, Nhì, Ba gửi medal và hệ thống tự đặt tên; giải khác gửi awardTitle. Các đội còn lại ELIMINATED. " +
    "Nếu chọn đội xếp sau thay đội xếp trước hoặc trao giải Nhất, Nhì, Ba khác thứ hạng sau khi phá hòa, gửi một councilReason nội bộ không để trống cho tất cả đội liên quan, tách biệt với lý do phá hòa.",
  tags,
  params,
  body: resultBody,
  response: {
    status: 200,
    description: "Kết quả dự thảo đã lưu.",
    schema: z.object({
      councilVersion: z.number().int().optional(),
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
  description:
    "Chỉ BTC của đơn vị được xem nội dung bản dự thảo đã lưu, hoặc nội dung đã phát hành khi vòng đã công bố.",
  tags,
  params,
  response: {
    status: 200,
    description: "Lớp công khai và lớp bảo mật theo đội của bản dự thảo.",
    schema: z.object({
      council: councilSummary.optional(),
      stale: z.boolean(),
      publishAt: z.iso.datetime().nullable(),
      publishedAt: z.iso.datetime().nullable(),
      publicLayer: z.array(publicResult),
      privateLayer: z.array(privateResult),
    }),
  },
  errors: ["VALIDATION_ERROR", "UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND"],
});

const councilPath = "/api/v1/rounds/{roundId}/council";
const councilErrors = [
  "VALIDATION_ERROR",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "SCORES_NOT_FINALIZED",
] as const;
export const readCouncilEndpoint = defineEndpoint({
  method: "get",
  path: councilPath,
  params,
  operationId: "API-171",
  tags,
  summary: "Xem dự thảo Hội đồng và lịch sử xét duyệt",
  response: {
    status: 200,
    description: "Theo quyền BTC hoặc Trưởng BGK",
    schema: councilSummary.extend({
      candidates: z.array(z.object({ id: z.uuid(), name: z.string() })),
      history: z.array(
        z.object({
          action: z.string(),
          at: z.string(),
          reason: z.string().nullable(),
          actorId: z.uuid().nullable(),
        }),
      ),
      rows: z.array(
        z.object({
          teamId: z.uuid(),
          name: z.string(),
          rank: z.number().nullable(),
          score: z.number().nullable(),
          outcome,
          awardTitle: z.string().nullable(),
          medal,
          tieBreakNote: z.string().nullable(),
          publicSummary: z.string().nullable(),
          councilComment: z.string().nullable(),
        }),
      ),
    }),
  },
  errors: councilErrors,
});
const version = z.number().int().nonnegative();
export const changeCouncilEndpoint = defineEndpoint({
  method: "post",
  path: councilPath,
  params,
  operationId: "API-172",
  tags,
  summary: "Chỉ định Trưởng BGK, trình, thu hồi hoặc xét duyệt dự thảo",
  body: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("ASSIGN"), version, chairId: z.uuid().toLowerCase() }),
    z.strictObject({
      action: z.literal("RETURN"),
      version,
      reason: z.string().trim().min(1).max(1000).refine(noNullCharacter, noNullMessage),
    }),
    z.strictObject({ action: z.enum(["SUBMIT", "WITHDRAW", "APPROVE"]), version }),
  ]),
  response: {
    status: 200,
    description: "Phiên bản sau thao tác",
    schema: z.object({ version, state: z.string() }),
  },
  errors: [...councilErrors, "CSRF_INVALID"],
});
