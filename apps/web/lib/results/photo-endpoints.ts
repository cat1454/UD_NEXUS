import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const TAGS = ["Công bố kết quả"] as const;
const uuid = z.uuid().transform((value) => value.toLowerCase());
const binary = { type: "string", format: "binary" } as const;
const WHO = "Thành viên BTC của cuộc thi (LEAD hoặc COLLABORATOR); người ngoài nhận 404.";
const PHOTO_PATH = "/api/v1/organizer/rounds/{roundId}/results/{resultId}/photo";
const photoParams = z.object({ roundId: uuid, resultId: uuid });
const READ_ERRORS = [
  "UNAUTHENTICATED",
  "ACCOUNT_SUSPENDED",
  "CONSENT_REQUIRED",
  "NOT_FOUND",
] as const;

export const listResultPhotosEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/organizer/rounds/{roundId}/results/photos",
  operationId: "API-226",
  summary: "Ảnh của các đội đạt giải",
  description: `${WHO} Chỉ gồm kết quả đạt giải đã công bố; vòng chưa công bố trả danh sách rỗng.`,
  tags: TAGS,
  params: z.object({ roundId: uuid }),
  response: {
    status: 200,
    description: "Đội đạt giải, xếp theo tên",
    schema: z.object({
      items: z.array(
        z.object({
          resultId: z.uuid(),
          teamName: z.string(),
          awardTitle: z.string().nullable(),
          medal: z.enum(["GOLD", "SILVER", "BRONZE"]).nullable(),
          photoUrl: z.string().nullable(),
        }),
      ),
    }),
  },
  errors: READ_ERRORS,
});

export const uploadResultPhotoEndpoint = defineEndpoint({
  method: "put",
  path: PHOTO_PATH,
  operationId: "API-227",
  summary: "Tải lên hoặc thay ảnh đội đạt giải",
  description: `${WHO} Chỉ nhận khi kết quả đã công bố và đội đạt giải, cuộc thi chưa lưu trữ, đơn vị không bị tạm dừng. PNG, JPEG hoặc WebP tối đa 5 MiB.`,
  tags: TAGS,
  params: photoParams,
  requestContent: {
    "multipart/form-data": { schema: z.object({ file: z.string().meta({ format: "binary" }) }) },
  },
  response: {
    status: 200,
    description: "Đường dẫn ảnh mới",
    schema: z.object({ photoUrl: z.string() }),
  },
  errors: [
    ...READ_ERRORS,
    "CSRF_INVALID",
    "FORBIDDEN",
    "CONFLICT",
    "INVALID_FILE_TYPE",
    "FILE_TOO_LARGE",
    "RATE_LIMITED",
  ],
});

export const deleteResultPhotoEndpoint = defineEndpoint({
  method: "delete",
  path: PHOTO_PATH,
  operationId: "API-228",
  summary: "Gỡ ảnh đội đạt giải",
  description: `${WHO} Gỡ được cả khi cuộc thi đã lưu trữ, để đáp ứng yêu cầu của người trong ảnh.`,
  tags: TAGS,
  params: photoParams,
  response: { status: 204, description: "Đã gỡ, kể cả khi chưa có ảnh" },
  errors: [...READ_ERRORS, "CSRF_INVALID", "FORBIDDEN"],
});

export const getResultPhotoEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/competitions/{slug}/results/{resultId}/photo",
  operationId: "API-229",
  summary: "Ảnh đội đạt giải",
  description:
    "Công khai, chỉ trả ảnh của kết quả đạt giải đã công bố. Lưu đệm 1 giờ khi đúng phiên bản `v`, để ảnh đã gỡ không nằm lâu trong bộ nhớ đệm.",
  tags: TAGS,
  params: z.object({ slug: z.string().min(1).max(120), resultId: uuid }),
  query: z.object({ v: z.string().max(16).optional() }),
  response: {
    status: 200,
    description: "Ảnh đội",
    content: {
      "image/png": { schema: binary },
      "image/jpeg": { schema: binary },
      "image/webp": { schema: binary },
    },
  },
  errors: ["NOT_FOUND"],
});
