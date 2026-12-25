import {
  EMAIL_DOMAIN_ACCOUNT_TYPES,
  EMAIL_DOMAIN_PROVIDERS,
  emailDomainNameSchema,
  pageQuerySchema,
  paginatedSchema,
  tenantIdSchema,
} from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

const ADMIN_DOMAIN_TAGS = ["Quản trị Đại học Đà Nẵng"] as const;

type JsonSchema = Record<string, unknown>;

const booleanFromQuery = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((value) => value === true || value === "true")
  .meta({
    description: "Lọc theo trạng thái kích hoạt (`true` hoặc `false`).",
    example: true,
    override: ({ jsonSchema }: { jsonSchema: JsonSchema }) => {
      delete jsonSchema.anyOf;
      Object.assign(jsonSchema, { type: "boolean" });
    },
  });

export const emailDomainUniversitySchema = z.object({
  id: z.uuid(),
  code: z.string().meta({ example: "DUT" }),
  name: z.string().meta({ example: "Trường Đại học Bách khoa - Đại học Đà Nẵng" }),
  isActive: z.boolean(),
});

export const emailDomainItemSchema = z
  .object({
    id: z.uuid(),
    domain: z.string().meta({ example: "sv1.dut.udn.vn" }),
    universityId: z.uuid(),
    university: emailDomainUniversitySchema,
    accountType: z.enum(EMAIL_DOMAIN_ACCOUNT_TYPES),
    provider: z.enum(EMAIL_DOMAIN_PROVIDERS),
    tenantId: z.string().nullable().meta({
      description: "Mã Entra ID tenant dự phòng cho OIDC Microsoft 365 sau v1.0.",
      example: "11111111-2222-3333-4444-555555555555",
    }),
    isActive: z.boolean(),
    updatedById: z.uuid().nullable(),
    updatedAt: z.string().meta({ format: "date-time" }),
  })
  .meta({ id: "EmailDomainItem" });

export const listAdminEmailDomainsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/admin/email-domains",
  operationId: "API-121-GET",
  summary: "Danh sách tên miền thư điện tử của các trường thành viên Đại học Đà Nẵng",
  description: [
    "Tra cứu danh sách tên miền thư điện tử kèm trường, loại tài khoản (`STUDENT` | `STAFF`), nhà cung cấp (`GOOGLE` | `MICROSOFT`), `tenantId` dự phòng và trạng thái kích hoạt (A02, QT1).",
    "Chỉ dành cho Quản trị viên Đại học Đà Nẵng (`system_role = ADMIN`).",
  ].join("\n\n"),
  tags: ADMIN_DOMAIN_TAGS,
  query: pageQuerySchema.extend({
    universityId: z.uuid().optional().meta({
      description: "Lọc theo trường thành viên Đại học Đà Nẵng.",
    }),
    accountType: z.enum(EMAIL_DOMAIN_ACCOUNT_TYPES).optional().meta({
      description: "Lọc theo loại tài khoản (`STUDENT` hoặc `STAFF`).",
    }),
    provider: z.enum(EMAIL_DOMAIN_PROVIDERS).optional().meta({
      description: "Lọc theo nhà cung cấp (`GOOGLE` hoặc `MICROSOFT`).",
    }),
    isActive: booleanFromQuery.optional(),
    keyword: z.string().trim().min(1).max(100).optional().meta({
      description: "Tìm kiếm theo tên miền hoặc mã/tên trường.",
      example: "dut.udn.vn",
    }),
  }),
  response: {
    status: 200,
    description: "Danh sách tên miền thư điện tử có phân trang",
    schema: paginatedSchema(emailDomainItemSchema),
  },
  errors: ["UNAUTHENTICATED", "ACCOUNT_SUSPENDED", "FORBIDDEN"],
});

export const createAdminEmailDomainEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/admin/email-domains",
  operationId: "API-121-POST",
  summary: "Thêm tên miền thư điện tử chính thức của trường thành viên",
  description: [
    "Gắn tên miền thư điện tử mới với một trường thành viên Đại học Đà Nẵng đang hoạt động, loại tài khoản (`STUDENT` | `STAFF`) và nhà cung cấp (`GOOGLE` | `MICROSOFT`) (A02, QT1).",
    "v1.0 chỉ đăng nhập qua Google OIDC; mọi tên miền đang kích hoạt (cả `GOOGLE` và `MICROSOFT`) đều nhận mã OTP 6 số xác minh email trường (ADR-15); `tenantId` tùy chọn để giữ sẵn cho OIDC Microsoft 365 sau v1.0 (chỉ áp dụng khi `provider = MICROSOFT`).",
    "Chặn các tên miền hộp thư cá nhân công cộng (`gmail.com`, `outlook.com`...) và đuôi dùng chung (`edu.vn`...) theo ADR-22.",
    "`accountType = STAFF` làm email thuộc tên miền tự được cấp vai trò Cán bộ, giảng viên khi xác minh lần đầu, nên trả 409 `CONFLICT` khi đang có tài khoản sinh viên xác minh bằng tên miền đó (ADR-57).",
  ].join("\n\n"),
  tags: ADMIN_DOMAIN_TAGS,
  body: z
    .object({
      domain: emailDomainNameSchema.meta({
        description:
          "Tên miền thư điện tử của trường (tự chuẩn hóa chữ thường, không chứa phần user@).",
        example: "sv1.dut.udn.vn",
      }),
      universityId: z.uuid().meta({
        description: "Mã định danh trường thành viên Đại học Đà Nẵng.",
      }),
      accountType: z.enum(EMAIL_DOMAIN_ACCOUNT_TYPES).meta({
        description: "Loại tài khoản của tên miền (`STUDENT` hoặc `STAFF`).",
        example: "STUDENT",
      }),
      provider: z.enum(EMAIL_DOMAIN_PROVIDERS).meta({
        description:
          "Nhà cung cấp (`GOOGLE` hoặc `MICROSOFT` — cả hai đều kích hoạt cho xác minh OTP ở v1.0 theo ADR-15).",
        example: "MICROSOFT",
      }),
      tenantId: tenantIdSchema.optional().meta({
        description:
          "Mã Entra ID tenant tùy chọn, dự phòng cho OIDC Microsoft 365 sau v1.0 (chỉ dùng cho `MICROSOFT`).",
        example: "11111111-2222-3333-4444-555555555555",
      }),
    })
    .strict()
    .superRefine((value, ctx) => {
      if (value.provider === "GOOGLE" && value.tenantId !== undefined && value.tenantId !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["tenantId"],
          message: "Mã tổ chức Microsoft chỉ dùng cho nhà cung cấp Microsoft 365.",
        });
      }
    }),
  response: {
    status: 201,
    description: "Đã thêm tên miền thư điện tử và kích hoạt",
    schema: emailDomainItemSchema,
  },
  errors: [
    "UNAUTHENTICATED",
    "CSRF_INVALID",
    "ACCOUNT_SUSPENDED",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "DOMAIN_EXISTS",
  ],
});

export const updateAdminEmailDomainEndpoint = defineEndpoint({
  method: "patch",
  path: "/api/v1/admin/email-domains/{domainId}",
  operationId: "API-122",
  summary: "Sửa cấu hình hoặc vô hiệu hóa tên miền thư điện tử",
  description: [
    "Cập nhật `accountType`, `provider`, `tenantId` hoặc bật/tắt `isActive` của tên miền (A02, QT1, QT12). Khi chuyển `provider` sang `GOOGLE`, `tenantId` cũ của Microsoft 365 được tự động xóa về `null`. Chặn bật lại `isActive = true` cho tên miền thuộc trường đang tạm ngừng (`409 CONFLICT`, nhất quán với `POST`). Chuyển sang `STAFF` cũng trả 409 `CONFLICT` khi đang có tài khoản sinh viên xác minh bằng tên miền đó (ADR-57).",
    "Khi dữ liệu thực sự thay đổi, ghi nhận người cập nhật (`updatedById`) và chuyển bản chụp kiểm toán tối thiểu hóa dữ liệu vào kênh ghi `audit_logs` trong cùng giao dịch.",
  ].join("\n\n"),
  tags: ADMIN_DOMAIN_TAGS,
  params: z.object({
    domainId: z.uuid().meta({
      description: "Mã định danh tên miền email (UUIDv7).",
    }),
  }),
  body: z
    .object({
      accountType: z.enum(EMAIL_DOMAIN_ACCOUNT_TYPES).optional().meta({
        description: "Loại tài khoản gắn với tên miền (`STUDENT` hoặc `STAFF`).",
        example: "STUDENT",
      }),
      provider: z.enum(EMAIL_DOMAIN_PROVIDERS).optional().meta({
        description: "Nhà cung cấp (`GOOGLE` hoặc `MICROSOFT`).",
        example: "MICROSOFT",
      }),
      tenantId: tenantIdSchema.optional().meta({
        description:
          "Mã Entra ID tenant dự phòng cho OIDC Microsoft 365 sau v1.0. Gửi `null` hoặc chuỗi rỗng để xóa.",
        example: "11111111-2222-3333-4444-555555555555",
      }),
      isActive: z.boolean().optional().meta({
        description: "Trạng thái kích hoạt cho đối chiếu OIDC và gửi OTP xác minh email trường.",
        example: false,
      }),
    })
    .strict()
    .refine(
      (value) =>
        value.accountType !== undefined ||
        value.provider !== undefined ||
        value.tenantId !== undefined ||
        value.isActive !== undefined,
      {
        message:
          "Cần gửi ít nhất một trường cần cập nhật (accountType, provider, tenantId, isActive).",
      },
    ),
  response: {
    status: 200,
    description: "Đã cập nhật tên miền thư điện tử",
    schema: emailDomainItemSchema,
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
