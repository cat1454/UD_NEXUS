import { defineEndpoint } from "@/lib/api/endpoint";
import { z } from "zod";

import { readFileForm } from "./file-input";
import { submissionIdParamsSchema } from "./endpoints";

const path = "/api/v1/submissions/{submissionId}/files";
const filePath = `${path}/{fileId}` as const;
const params = submissionIdParamsSchema.extend({ fileId: z.uuid() });
const tags = ["Bài nộp"];
const csrfHeaders = z.object({ "X-CSRF-Token": z.string().min(1) });
const binary = { type: "string", format: "binary" } as const;
const authErrors = ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "NOT_FOUND"] as const;
const writeErrors = [
  ...authErrors,
  "CSRF_INVALID",
  "CONFLICT",
  "ROUND_NOT_OPEN",
  "DEADLINE_PASSED",
] as const;

const fileBody = z.strictObject({ file: z.file().meta({ format: "binary" }) });

export const uploadSubmissionFileEndpoint = defineEndpoint({
  method: "post",
  path,
  params: submissionIdParamsSchema,
  operationId: "API-37",
  headers: csrfHeaders,
  tags,
  summary: "Tải tệp dự thi",
  description:
    "Một tệp PDF mỗi lượt, mặc định tối đa 20 MiB/tệp và 5 tệp/hồ sơ. Từ chối PDF mã hóa, có JavaScript, lệnh mở chương trình, đa phương tiện hoặc tệp đính kèm. Cần cookie phiên và X-CSRF-Token.",
  requestContent: { "multipart/form-data": { schema: fileBody } },
  readBody: readFileForm,
  body: fileBody,
  response: {
    status: 201,
    description: "Tệp đã đạt kiểm tra cấu trúc PDF và được lưu.",
    schema: z.object({ fileId: z.uuid(), scanStatus: z.literal("CLEAN") }),
  },
  errors: [...writeErrors, "INVALID_FILE_TYPE", "FILE_TOO_LARGE"],
});

export const downloadSubmissionFileEndpoint = defineEndpoint({
  method: "get",
  path: filePath,
  params,
  operationId: "API-38-GET",
  tags,
  summary: "Tải xuống tệp dự thi đã đạt kiểm tra an toàn",
  description:
    "Chỉ tải tệp CLEAN. BTC, Giám khảo và Cố vấn chỉ mở được tệp thuộc bản nộp chính thức. Quyền Cố vấn yêu cầu lời mời còn hiệu lực và lịch BOOKED/DONE đúng đội và vòng theo J05.",
  response: {
    status: 200,
    description: "Tệp đính kèm.",
    content: {
      "application/pdf": { schema: binary },
      "application/vnd.openxmlformats-officedocument.presentationml.presentation": {
        schema: binary,
      },
      "image/png": { schema: binary },
      "image/jpeg": { schema: binary },
    },
    headers: z.object({
      "Content-Disposition": z.string(),
      "X-Content-Type-Options": z.literal("nosniff"),
      "Cache-Control": z.literal("private, no-store"),
    }),
  },
  errors: authErrors,
});

export const deleteSubmissionFileEndpoint = defineEndpoint({
  method: "delete",
  path: filePath,
  params,
  operationId: "API-38-DELETE",
  headers: csrfHeaders,
  tags,
  summary: "Xóa tệp dự thi",
  description:
    "Thành viên đội trước hạn, cần X-CSRF-Token. Tệp đã nằm trong một lần nộp chính thức chỉ rời khỏi hồ sơ và các lần nộp sau; bản ghi và tệp trong kho được giữ cho lần nộp cũ.",
  response: { status: 204, description: "Đã xóa tệp khỏi hồ sơ." },
  errors: writeErrors,
});
