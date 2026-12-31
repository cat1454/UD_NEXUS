import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const params = z.object({ unitId: z.uuid().transform((value) => value.toLowerCase()) });
const binary = { type: "string", format: "binary" } as const;
const TAGS = ["Đơn vị tổ chức"] as const;
const IMAGE_CONTENT = {
  "image/png": { schema: binary },
  "image/jpeg": { schema: binary },
  "image/webp": { schema: binary },
};
const LOGO_WHO = "Chủ trì (LEAD) của đơn vị APPROVED và không bị tạm dừng.";
const WRITE_ERRORS = [
  "UNAUTHENTICATED",
  "ACCOUNT_SUSPENDED",
  "CONSENT_REQUIRED",
  "CSRF_INVALID",
  "FORBIDDEN",
  "NOT_FOUND",
  "UNIT_NOT_APPROVED",
] as const;

export const uploadUnitLogoEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/organizer/units/{unitId}/logo",
  operationId: "API-222",
  summary: "Tải lên hoặc thay logo đơn vị",
  description: `${LOGO_WHO} Nhận PNG, JPEG hoặc WebP tối đa 5 MiB.`,
  tags: TAGS,
  params,
  requestContent: {
    "multipart/form-data": { schema: z.object({ file: z.string().meta({ format: "binary" }) }) },
  },
  response: {
    status: 200,
    description: "Đường dẫn logo mới",
    schema: z.object({ logoUrl: z.string() }),
  },
  errors: [...WRITE_ERRORS, "INVALID_FILE_TYPE", "FILE_TOO_LARGE", "RATE_LIMITED"],
});

export const deleteUnitLogoEndpoint = defineEndpoint({
  method: "delete",
  path: "/api/v1/organizer/units/{unitId}/logo",
  operationId: "API-223",
  summary: "Gỡ logo đơn vị",
  description: `${LOGO_WHO} Gỡ xong thì dùng lại logo trường.`,
  tags: TAGS,
  params,
  response: { status: 204, description: "Đã gỡ, kể cả khi chưa có logo" },
  errors: WRITE_ERRORS,
});

export const getUnitLogoEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer-units/{unitId}/logo",
  operationId: "API-224",
  summary: "Logo đơn vị tổ chức",
  description: "Công khai, chỉ trả logo của đơn vị APPROVED.",
  tags: TAGS,
  params,
  query: z.object({ v: z.string().max(16).optional() }),
  response: { status: 200, description: "Ảnh logo", content: IMAGE_CONTENT },
  errors: ["NOT_FOUND"],
});

export const getUnitEvidenceEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/units/{unitId}/evidence",
  operationId: "API-225",
  summary: "Mở tệp minh chứng của đơn vị",
  description:
    "Thành viên còn hiệu lực của đơn vị, Chủ trì của đơn vị quản lý trực tiếp đã duyệt, hoặc Quản trị viên Đại học Đà Nẵng. Người khác nhận 404. Không lưu đệm.",
  tags: TAGS,
  params,
  response: {
    status: 200,
    description: "Tệp minh chứng, mở ngay trong trình duyệt",
    content: { "application/pdf": { schema: binary }, ...IMAGE_CONTENT },
    headers: z.object({
      "Content-Disposition": z.string(),
      "X-Content-Type-Options": z.literal("nosniff"),
      "Cache-Control": z.literal("private, no-store"),
    }),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "CONSENT_REQUIRED", "NOT_FOUND"],
});
