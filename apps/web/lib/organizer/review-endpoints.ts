import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";

const path = "/api/v1/organizer/submissions/{submissionId}";
const params = z.object({ submissionId: z.uuid().toLowerCase() });
const verdict = z.enum(["OK", "NEEDS_ATTENTION"]);
const review = z.object({ reviewVerdict: verdict.nullable(), reviewNote: z.string().nullable() });
const detail = review.extend({
  competitionId: z.uuid(),
  teamName: z.string(),
  version: z.number().int(),
  currentVersion: z.number().int(),
  history: z.array(z.object({ version: z.number(), createdAt: z.iso.datetime() })),
  fields: z.record(z.string(), z.string()),
  links: z.array(
    z.object({
      linkId: z.uuid(),
      fieldKey: z.string(),
      url: z.string(),
      embeddable: z.boolean(),
      checkStatus: z.enum(["PENDING", "PUBLIC_OK", "PRIVATE", "BLOCKED_DOMAIN", "UNREACHABLE"]),
      failureReason: z.string().nullable(),
    }),
  ),
  files: z.array(
    z.object({
      fileId: z.uuid(),
      originalName: z.string(),
      sizeBytes: z.number(),
      mimeType: z.string(),
      scanStatus: z.literal("CLEAN"),
    }),
  ),
});
export type ReviewDetail = z.infer<typeof detail>;
export const readReviewEndpoint = defineEndpoint({
  method: "get",
  path,
  params,
  operationId: "API-92",
  summary: "Rà soát phiên bản bài dự thi đã nộp",
  tags: ["Ban tổ chức"],
  query: z.object({ version: z.coerce.number().int().positive().max(2147483647).optional() }),
  response: { status: 200, description: "Bài đã nộp và nhận xét của đơn vị", schema: detail },
  errors: ["NOT_FOUND", "UNAUTHENTICATED", "VALIDATION_ERROR", "CONFLICT", "FORBIDDEN"],
});
export const writeReviewEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/organizer/submissions/{submissionId}/review",
  params,
  operationId: "API-93",
  summary: "Ghi kết luận và nhận xét rà soát",
  tags: ["Ban tổ chức"],
  body: z.strictObject({
    verdict,
    note: z
      .string()
      .trim()
      .refine((v) => !v.includes("\u0000")),
    version: z.number().int().positive().optional(),
  }),
  response: { status: 200, description: "Kết luận đã lưu", schema: review },
  errors: [
    "NOT_FOUND",
    "UNAUTHENTICATED",
    "VALIDATION_ERROR",
    "CONFLICT",
    "CSRF_INVALID",
    "FORBIDDEN",
  ],
});
