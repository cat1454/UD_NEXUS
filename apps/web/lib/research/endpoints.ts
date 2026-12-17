import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

// PostgreSQL TEXT không lưu được ký tự NUL. Báo lỗi ngay tại trường nhập.
const text = z.string().refine((value) => !value.includes("\u0000"), "Không được chứa ký tự NUL.");
const content = text.max(10_000);
const requiredText = text.trim().min(1);
const draft = z.strictObject({
  title: requiredText.max(255),
  summary: requiredText.max(10_000),
});
const proposal = draft.extend({
  question: content.nullable(),
  objective: content.nullable(),
  method: content.nullable(),
  advisorId: z.uuid().nullable(),
  unitId: z.uuid().nullable(),
});
const created = z.object({ id: z.uuid(), status: z.literal("DRAFT") });
const sessionErrors = [
  "UNAUTHENTICATED",
  "ACCOUNT_SUSPENDED",
  "ANON_RESTRICTED",
  "CSRF_INVALID",
  "FORBIDDEN",
  "SERVICE_NOT_READY",
] as const;

export const createResearchProjectEndpoint = defineEndpoint({
  operationId: "API-135",
  method: "post",
  path: "/api/v1/research-projects",
  tags: ["Nghiên cứu khoa học"],
  summary: "Tạo bản nháp thuyết minh",
  description:
    "Sinh viên ACTIVE có định danh trường trở thành chủ nhiệm. Cần phiên và X-CSRF-Token.",
  body: draft,
  response: { status: 201, description: "Đã tạo đề tài", schema: created },
  errors: [...sessionErrors, "STUDENT_IDENTITY_REQUIRED"],
});

export const updateResearchProjectEndpoint = defineEndpoint({
  operationId: "API-136",
  method: "patch",
  path: "/api/v1/research-projects/{id}",
  tags: ["Nghiên cứu khoa học"],
  summary: "Sửa bản nháp thuyết minh",
  description:
    "Chỉ chủ nhiệm được sửa khi còn DRAFT. Gửi ít nhất một trường. Bỏ qua trường để giữ giá trị, gửi null để xóa trường tùy chọn. Cần phiên và X-CSRF-Token.",
  params: z.object({ id: z.uuid() }),
  body: proposal
    .partial()
    .refine((patch) => Object.keys(patch).length > 0, {
      message: "Cần gửi ít nhất một trường để sửa thuyết minh.",
    })
    .meta({ minProperties: 1 }),
  response: {
    status: 200,
    description: "Thuyết minh đã lưu",
    schema: proposal.extend({
      ...created.shape,
      leadId: z.uuid(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
    }),
  },
  errors: [...sessionErrors, "NOT_FOUND", "CONFLICT"],
});
