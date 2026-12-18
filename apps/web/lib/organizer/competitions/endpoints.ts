import { pageQuerySchema, paginatedSchema } from "@ud-nexus/core";
import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { competitionDraftSchema } from "./schema";

const tags = ["Cuộc thi của Ban Tổ Chức"] as const;
const commonErrors = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "CONSENT_REQUIRED"] as const;
const competitionSummarySchema = z.object({
  id: z.uuid(),
  unitId: z.uuid(),
  slug: z.string(),
  title: z.string(),
  template: z.enum(["HACKATHON_48H", "STARTUP_3_ROUNDS", "DIGITAL_TRANSFORMATION"]),
  status: z.enum(["DRAFT", "PUBLISHED", "JUDGING", "RESULTS_STAGED", "RESULTS_PUBLISHED", "ARCHIVED"]),
  createdAt: z.iso.datetime().optional(),
});

export const listOrganizerCompetitionsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/competitions",
  operationId: "API-82",
  summary: "Danh sách cuộc thi của đơn vị",
  tags,
  query: pageQuerySchema.extend({
    unitId: z.uuid(),
    status: z.enum(["DRAFT", "PUBLISHED", "JUDGING", "RESULTS_STAGED", "RESULTS_PUBLISHED", "ARCHIVED"]).optional(),
  }),
  response: { status: 200, description: "Danh sách cuộc thi trong phạm vi BTC", schema: paginatedSchema(competitionSummarySchema) },
  errors: [...commonErrors, "FORBIDDEN", "NOT_FOUND"],
});

export const createOrganizerCompetitionEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/organizer/competitions",
  operationId: "API-83",
  summary: "Khởi tạo cuộc thi từ biểu mẫu",
  description: "Tạo bản nháp và lịch Phiên ghép đội chính thức trong cùng yêu cầu. Chỉ đơn vị đã APPROVED được tạo cuộc thi (QT2).",
  tags,
  body: competitionDraftSchema,
  response: { status: 201, description: "Đã lưu bản nháp", schema: competitionSummarySchema },
  errors: [...commonErrors, "CSRF_INVALID", "FORBIDDEN", "NOT_FOUND", "UNIT_NOT_APPROVED", "VALIDATION_ERROR", "CONFLICT"],
});

export const updateOrganizerCompetitionEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/organizer/competitions/{competitionId}",
  operationId: "API-84",
  summary: "Cập nhật thông tin cuộc thi",
  description: "Cập nhật bản nháp và đồng bộ idempotent các phiên còn SCHEDULED; phiên đã chạy không được sửa/xóa (QT4, QT12).",
  tags,
  params: z.object({ competitionId: z.uuid() }),
  body: competitionDraftSchema,
  response: { status: 200, description: "Đã cập nhật cuộc thi", schema: competitionSummarySchema },
  errors: [...commonErrors, "CSRF_INVALID", "FORBIDDEN", "NOT_FOUND", "VALIDATION_ERROR", "CONFLICT"],
});
