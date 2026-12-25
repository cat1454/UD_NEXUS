import { STUDENT_CODE_MAX_LENGTH, SYSTEM_ROLES } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const PROFILE_TAGS = ["Hồ sơ & Xác minh"] as const;
const UNIVERSITY_TAGS = ["Danh mục"] as const;

export const universityItemSchema = z.object({
  id: z.uuid(),
  code: z.string().meta({ example: "DUT" }),
  name: z.string().meta({ example: "Trường Đại học Bách khoa - Đại học Đà Nẵng" }),
});

export const listUniversitiesEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/universities",
  operationId: "API-15",
  summary: "Danh sách trường thành viên Đại học Đà Nẵng",
  description:
    "Trả danh mục các trường thành viên đang hoạt động dùng cho form khai báo và bộ lọc (QT1, U02, A02).",
  tags: UNIVERSITY_TAGS,
  response: {
    status: 200,
    description: "Danh sách trường thành viên đang kích hoạt",
    schema: z.array(universityItemSchema),
  },
});

export const updateStudentIdentityEndpoint = defineEndpoint({
  method: "put",
  path: "/api/v1/me/student-identity",
  operationId: "API-08",
  summary: "Khai báo Trường thành viên và Mã số sinh viên (dự phòng)",
  description: [
    "Dành cho sinh viên dùng email cá nhân khi chưa có hoặc mất email trường (QT1, U02).",
    "Yêu cầu đã chấp thuận mục đích `STUDENT_CODE` ở phiên bản điều khoản hiện hành (QT12).",
    "Gán `verificationStatus = UNVERIFIED` để BTC/Admin đối chiếu; trả `404 NOT_FOUND` nếu trường không tồn tại hoặc đã ngừng hoạt động; trả `409 CONFLICT` nếu tài khoản đã được xác minh (`DOMAIN_VERIFIED` hoặc `MANUALLY_VERIFIED` — chặn mọi trạng thái khác `UNVERIFIED` để không tự hạ mức xác minh) hoặc MSSV đã gắn với tài khoản khác trong cùng trường.",
  ].join("\n\n"),
  tags: PROFILE_TAGS,
  body: z.object({
    universityId: z.uuid().meta({ description: "Mã định danh trường thành viên Đại học Đà Nẵng." }),
    studentCode: z
      .string()
      .trim()
      .min(1)
      .max(STUDENT_CODE_MAX_LENGTH)
      .meta({ description: "Mã số sinh viên tại trường đã chọn.", example: "102210001" }),
  }),
  response: {
    status: 200,
    description: "Đã ghi nhận Trường thành viên và MSSV, chờ BTC/Admin đối chiếu",
    schema: z.object({
      universityId: z.uuid(),
      studentCode: z.string(),
      verificationStatus: z.literal("UNVERIFIED"),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "CONSENT_REQUIRED",
    "NOT_FOUND",
    "CONFLICT",
  ],
});

export const requestSchoolEmailOtpEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/me/school-email/request-otp",
  operationId: "API-133",
  summary: "Gửi mã OTP 6 số xác minh email trường Đại học Đà Nẵng",
  description: [
    "Sinh mã OTP 6 số (TTL 10 phút) lưu dạng băm HMAC-SHA256 / SHA-256 trên Redis (`verify_email:{userId}`) và gửi tới `schoolEmail` thuộc danh sách tên miền đang kích hoạt (Google Workspace hoặc Microsoft 365 — D18, ADR-15).",
    "Giới hạn tốc độ nguyên tử: tối đa 1 lần / 60 giây và 5 lần / giờ tính theo cả tài khoản (`userId`) lẫn địa chỉ email trường (`schoolEmail`, lưu khóa băm SHA-256 trên Redis).",
  ].join("\n\n"),
  tags: PROFILE_TAGS,
  body: z.object({
    schoolEmail: z.string().trim().email().max(255).meta({
      description: "Email trường Đại học Đà Nẵng cần xác minh.",
      example: "sv.a@sv1.dut.udn.vn",
    }),
    forStaffRole: z.boolean().default(false).meta({
      description:
        "Đặt `true` ở lối Giảng viên: từ chối email sinh viên của trường có tên miền cán bộ riêng, trước khi gửi mã.",
    }),
  }),
  response: {
    status: 202,
    description: "Đã gửi mã OTP 6 số tới email trường",
    schema: z.object({
      expiresInSeconds: z.number().int().meta({ example: 600 }),
      resendAfterSeconds: z.number().int().meta({ example: 60 }),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED",
    "SCHOOL_EMAIL_TAKEN",
    "CONFLICT",
    "RATE_LIMITED",
    "SERVICE_NOT_READY",
  ],
});

export const verifySchoolEmailOtpEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/me/school-email/verify-otp",
  operationId: "API-134",
  summary: "Xác nhận mã OTP 6 số email trường Đại học Đà Nẵng",
  description: [
    "Đối chiếu mã OTP 6 số bằng Redis Lua nguyên tử với phép so sánh hằng thời gian trên băm OTP (tối đa 5 lần sai; lần sai thứ 5 hủy mã ngay).",
    "Thành công cấp ngay `verificationStatus = DOMAIN_VERIFIED`, gắn `universityId` và `schoolEmail`. Tên miền cán bộ (`email_domains.account_type = STAFF`) đổi `systemRole` từ `STUDENT` sang `STAFF` và ghi `audit_logs`, trừ khi tài khoản còn đội thi hoặc đề tài đang mở; không bao giờ cấp `ADMIN` (ADR-57). Trả `409 CONFLICT` nếu tài khoản đã xác minh hoặc `schoolEmail` đã gắn cho tài khoản khác.",
  ].join("\n\n"),
  tags: PROFILE_TAGS,
  body: z.object({
    schoolEmail: z
      .string()
      .trim()
      .email()
      .max(255)
      .meta({ description: "Email trường đã nhận mã OTP.", example: "sv.a@sv1.dut.udn.vn" }),
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Mã OTP phải gồm đúng 6 chữ số.")
      .meta({ description: "Mã OTP 6 chữ số nhận qua email.", example: "123456" }),
  }),
  response: {
    status: 200,
    description: "Xác minh email trường thành công",
    schema: z.object({
      universityId: z.uuid(),
      schoolEmail: z.string(),
      verificationStatus: z.literal("DOMAIN_VERIFIED"),
      verifiedAt: z.string().meta({ format: "date-time" }),
      systemRole: z.enum(SYSTEM_ROLES).meta({ description: "Vai trò sau khi xác minh." }),
    }),
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "OTP_INVALID_OR_EXPIRED",
    "OTP_MAX_ATTEMPTS",
    "SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED",
    "SCHOOL_EMAIL_TAKEN",
    "CONFLICT",
  ],
});
