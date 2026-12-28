import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";
import {
  APPEARANCE_ASSETS,
  PRIZE_EMBLEMS,
  competitionAppearanceSchema,
  themeColorSchema,
} from "@/lib/competitions/appearance";

const TAGS = ["Cổng Ban Tổ Chức"] as const;
const WHO =
  "Thành viên LEAD/COLLABORATOR của đơn vị APPROVED, khi cuộc thi chưa lưu trữ (khác ARCHIVED).";
const competitionId = z.uuid().transform((value) => value.toLowerCase());
const assetParams = z.object({ competitionId, asset: z.enum(APPEARANCE_ASSETS) });
const BASE_ERRORS = [
  "UNAUTHENTICATED",
  "ACCOUNT_SUSPENDED",
  "CSRF_INVALID",
  "FORBIDDEN",
  "NOT_FOUND",
  "UNIT_NOT_APPROVED",
  "CONFLICT",
] as const;

export const updateCompetitionAppearanceEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/organizer/competitions/{competitionId}/appearance",
  operationId: "API-218",
  summary: "Đổi màu và hình giải thưởng của cuộc thi",
  description: `${WHO} \`themeColor: null\` trở về màu mặc định.`,
  tags: TAGS,
  params: z.object({ competitionId }),
  body: z.strictObject({
    themeColor: themeColorSchema.nullable(),
    prizeEmblem: z.enum(PRIZE_EMBLEMS),
  }),
  response: {
    status: 200,
    description: "Giao diện sau khi lưu",
    schema: competitionAppearanceSchema,
  },
  errors: [...BASE_ERRORS, "VALIDATION_ERROR"],
});

export const uploadCompetitionAppearanceAssetEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/organizer/competitions/{competitionId}/appearance/{asset}",
  operationId: "API-219",
  summary: "Tải lên hoặc thay logo, hình giải thưởng, ảnh nền kết quả",
  description: `${WHO} Nhận PNG, JPEG hoặc WebP tối đa 5 MiB.`,
  tags: TAGS,
  params: assetParams,
  requestContent: {
    "multipart/form-data": {
      schema: z.object({ file: z.string().meta({ format: "binary" }) }),
    },
  },
  response: {
    status: 200,
    description: "Giao diện sau khi lưu",
    schema: competitionAppearanceSchema,
  },
  errors: [...BASE_ERRORS, "INVALID_FILE_TYPE", "FILE_TOO_LARGE"],
});

export const deleteCompetitionAppearanceAssetEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/organizer/competitions/{competitionId}/appearance/{asset}",
  operationId: "API-220",
  summary: "Gỡ logo, hình giải thưởng hoặc ảnh nền kết quả",
  description: WHO,
  tags: TAGS,
  params: assetParams,
  response: { status: 204, description: "Đã gỡ, kể cả khi chưa có ảnh" },
  errors: BASE_ERRORS,
});
