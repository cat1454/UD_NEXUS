import {
  pageQuerySchema,
  paginatedSchema,
  STUDENT_VERIFICATION_REASON_MAX_LENGTH,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const ADMIN_TAGS = ["Quản trị Đại học Đà Nẵng"] as const;
export const VERIFICATION_STATUSES = [
  "UNVERIFIED",
  "DOMAIN_VERIFIED",
  "MANUALLY_VERIFIED",
] as const;

export const adminUserVerificationItemSchema = z
  .object({
    id: z.uuid(),
    fullName: z.string(),
    email: z.email(),
    studentCode: z.string().nullable(),
    verificationStatus: z.enum(VERIFICATION_STATUSES),
    awaitingIdentityUpdate: z.boolean().meta({
      description: "Hồ sơ đã bị Admin từ chối và sinh viên chưa đổi trường hoặc MSSV.",
    }),
    universityId: z.uuid().nullable(),
    university: z
      .object({ id: z.uuid(), code: z.string(), name: z.string(), isActive: z.boolean() })
      .nullable(),
    accountStatus: z.string(),
    verifiedById: z.uuid().nullable(),
    verifiedAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: "AdminUserVerificationItem" });

export const listAdminUsersVerificationEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/users",
  operationId: "API-120-GET",
  summary: "Danh sách tài khoản sinh viên cần đối chiếu",
  description: [
    "Tra cứu tài khoản `STUDENT` có consent `STUDENT_CODE` hiện hành và chưa ẩn danh; filter theo trạng thái xác minh/trường, tìm theo họ tên, email hoặc MSSV, có phân trang (A01, QT1, QT12).",
    "Chỉ dành cho Quản trị viên Đại học Đà Nẵng (`system_role = ADMIN`). `DOMAIN_VERIFIED` được giữ nguyên, không hạ trạng thái.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  query: pageQuerySchema.extend({
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    universityId: z.uuid().optional(),
    keyword: z.string().trim().min(1).max(100).optional().meta({
      description:
        "Tìm trong họ tên, email cá nhân hoặc MSSV; chỉ tra cứu hồ sơ đã đồng ý STUDENT_CODE.",
    }),
  }),
  response: {
    status: 200,
    description: "Danh sách tài khoản sinh viên có phân trang",
    schema: paginatedSchema(adminUserVerificationItemSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

export const verifyAdminUserEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/admin/users/{userId}/verification",
  operationId: "API-120-PATCH",
  summary: "Đối chiếu danh tính tài khoản sinh viên",
  description: [
    "Quản trị viên toàn Đại học Đà Nẵng xác nhận tài khoản `STUDENT` đang `UNVERIFIED` theo trường và MSSV đã khai báo; `VERIFY` thành `MANUALLY_VERIFIED`, `REJECT` giữ `UNVERIFIED` (QT1, QT12). Cả hai quyết định đều phải ghi lý do vào audit. Sinh viên nhận thông báo kết quả; khi từ chối, thông báo kèm nguyên văn lý do (ADR-51). Sau khi từ chối, chỉ xét lại khi trường hoặc MSSV thay đổi.",
    "Giữ khóa danh tính dùng chung với API-08, API-106 và OTP; hồ sơ không có consent `STUDENT_CODE` hiện hành được ẩn như không tồn tại.",
  ].join("\n\n"),
  tags: ADMIN_TAGS,
  params: z.object({ userId: z.uuid().transform((value) => value.toLowerCase()) }),
  body: z.strictObject({
    decision: z.enum(["VERIFY", "REJECT"]),
    reason: z
      .string()
      .trim()
      .min(1)
      .max(STUDENT_VERIFICATION_REASON_MAX_LENGTH)
      .refine((value) => !value.includes("\u0000"), "Lý do không được chứa ký tự NUL."),
  }),
  response: {
    status: 200,
    description: "Kết quả đối chiếu danh tính sinh viên",
    schema: z
      .object({
        userId: z.uuid(),
        decision: z.enum(["VERIFY", "REJECT"]),
        verificationStatus: z.enum(["MANUALLY_VERIFIED", "UNVERIFIED"]),
        reason: z.string(),
        universityId: z.uuid().nullable(),
        studentCode: z.string().nullable(),
        verifiedById: z.uuid().nullable(),
        verifiedAt: z.iso.datetime().nullable(),
      })
      .meta({ id: "AdminUserVerificationResult" }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
  ],
});
