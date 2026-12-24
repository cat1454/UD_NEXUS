import {
  EMAIL_DOMAIN_ACCOUNT_TYPES,
  EMAIL_DOMAIN_PROVIDERS,
  GRANTABLE_UNIT_TYPES,
  STUDENT_VERIFICATION_REASON_MAX_LENGTH,
  emailDomainNameSchema,
  tenantIdSchema,
} from "@ud-nexus/core";
import "@ud-nexus/core/zod-locale";
import { z } from "zod";

export const ADMIN_USER_DECISIONS = ["VERIFY", "REJECT"] as const;
export type AdminUserDecision = (typeof ADMIN_USER_DECISIONS)[number];

export const UNIT_TYPE_LABELS: Readonly<Record<string, string>> = {
  CLUB: "Câu lạc bộ",
  YOUTH_UNION: "Đoàn - Hội",
  FACULTY: "Khoa",
  UNIVERSITY: "Trường thành viên",
};

export const UNIT_STATUS_LABELS: Readonly<Record<string, { label: string; status: string }>> = {
  PENDING: { label: "Chờ thẩm định", status: "PENDING" },
  NEEDS_INFO: { label: "Cần bổ sung", status: "NEEDS_INFO" },
  APPROVED: { label: "Đã phê duyệt", status: "APPROVED" },
  REJECTED: { label: "Đã từ chối", status: "REJECTED" },
};

export const VERIFICATION_STATUS_LABELS: Readonly<
  Record<string, { label: string; status: string }>
> = {
  UNVERIFIED: { label: "Chưa xác minh", status: "UNVERIFIED" },
  DOMAIN_VERIFIED: { label: "Xác thực theo tên miền", status: "DOMAIN_VERIFIED" },
  MANUALLY_VERIFIED: { label: "Đã xác minh thủ công", status: "MANUALLY_VERIFIED" },
};

export const ACCOUNT_TYPE_LABELS: Readonly<Record<string, string>> = {
  STUDENT: "Sinh viên",
  STAFF: "Cán bộ, giảng viên",
};

export const PROVIDER_LABELS: Readonly<Record<string, string>> = {
  GOOGLE: "Google Workspace",
  MICROSOFT: "Microsoft 365",
};

const unitLeadShape = {
  leadName: z
    .string()
    .trim()
    .min(1, "Nhập họ tên người phụ trách.")
    .max(120, "Họ tên tối đa 120 ký tự."),
  leadEmail: z.email("Nhập email hợp lệ.").max(255, "Email tối đa 255 ký tự.").toLowerCase(),
};

/** Mời, gửi lại hoặc đổi người nhận lời mời Chủ trì (API-206). */
export const unitLeadSchema = z.strictObject(unitLeadShape);

/** Quản trị ĐHĐN cấp đơn vị (API-205); biểu mẫu và API dùng chung. */
export const grantUnitSchema = z
  .strictObject({
    name: z.string().trim().min(1, "Nhập tên đơn vị.").max(255, "Tên đơn vị tối đa 255 ký tự."),
    unitType: z.enum(GRANTABLE_UNIT_TYPES),
    universityId: z
      .uuid()
      .transform((value) => value.toLowerCase())
      .nullable()
      .optional()
      .meta({ description: "Chỉ dùng với EQUIVALENT_UNIT; bỏ trống là đơn vị cấp ĐHĐN." }),
    ...unitLeadShape,
  })
  .refine(({ unitType, universityId }) => unitType === "EQUIVALENT_UNIT" || !universityId, {
    path: ["universityId"],
    message: "Đoàn và Hội Sinh viên ĐHĐN không thuộc riêng trường nào.",
  });

/**
 * Schema xác minh tài khoản sinh viên bởi Admin (API-120-PATCH).
 * Cả VERIFY và REJECT đều yêu cầu lý do không rỗng và không chứa ký tự NUL.
 */
export const adminUserVerificationFormSchema = z.object({
  decision: z.enum(ADMIN_USER_DECISIONS),
  reason: z
    .string()
    .trim()
    .min(1, "Vui lòng nhập lý do đối chiếu (bắt buộc khi xác nhận hoặc từ chối).")
    .max(
      STUDENT_VERIFICATION_REASON_MAX_LENGTH,
      `Lý do không được vượt quá ${STUDENT_VERIFICATION_REASON_MAX_LENGTH} ký tự.`,
    )
    .refine((value) => !value.includes("\u0000"), "Lý do chứa ký tự không hợp lệ."),
});

/**
 * Schema tạo mới tên miền thư điện tử (API-121-POST).
 */
export const createEmailDomainFormSchema = z
  .object({
    domain: emailDomainNameSchema,
    universityId: z.uuid("Vui lòng chọn trường thành viên Đại học Đà Nẵng hợp lệ."),
    accountType: z.enum(EMAIL_DOMAIN_ACCOUNT_TYPES),
    provider: z.enum(EMAIL_DOMAIN_PROVIDERS),
    tenantId: tenantIdSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.provider === "GOOGLE" && value.tenantId !== undefined && value.tenantId !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["tenantId"],
        message: "Mã tổ chức Microsoft chỉ dùng cho nhà cung cấp Microsoft 365.",
      });
    }
  });

/**
 * Schema cập nhật tên miền thư điện tử (API-122).
 */
export const updateEmailDomainFormSchema = z
  .object({
    accountType: z.enum(EMAIL_DOMAIN_ACCOUNT_TYPES),
    provider: z.enum(EMAIL_DOMAIN_PROVIDERS),
    tenantId: tenantIdSchema.optional(),
    isActive: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.provider === "GOOGLE" && value.tenantId !== undefined && value.tenantId !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["tenantId"],
        message: "Mã tổ chức Microsoft chỉ dùng cho nhà cung cấp Microsoft 365.",
      });
    }
  });

export const SYSTEM_ROLE_REASON_MAX_LENGTH = 500;
