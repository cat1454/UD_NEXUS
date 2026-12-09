import { CONSENT_POLICY_VERSION, CONSENT_PURPOSES } from "@ud-nexus/core";
import { z } from "zod";

import { defineEndpoint } from "@/lib/api/endpoint";

import { OIDC_PROVIDERS } from "./oidc-provider";

const TAGS = ["Xác thực"] as const;

const providerParams = z.object({
  provider: z.enum(OIDC_PROVIDERS).meta({
    description: "Nhà cung cấp OIDC. v1.0 chỉ hỗ trợ `google` (ADR-13).",
    example: "google",
  }),
});

export const oidcStartEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/auth/oidc/{provider}/start",
  operationId: "API-01",
  summary: "Đăng nhập OIDC — chuyển tới nhà cung cấp",
  description: [
    "Chuyển 302 tới trang đăng nhập của nhà cung cấp kèm `state`, `nonce` và `code_challenge` (PKCE S256).",
    "Đặt cookie HttpOnly ngắn hạn `ud_oidc` (10 phút) giữ các giá trị cần đối chiếu ở callback.",
    "Khi máy chủ chưa cấu hình OAuth client, trả 503 SERVICE_NOT_READY (dùng đăng nhập giả lập ở môi trường dev).",
  ].join("\n\n"),
  tags: TAGS,
  params: providerParams,
  query: z.object({
    returnTo: z.string().max(2048).optional().meta({
      description:
        "Đường dẫn nội bộ để quay lại sau đăng nhập, bắt đầu bằng `/` và không bắt đầu bằng `//`. Giá trị khác bị thay bằng `/`.",
      example: "/competitions/khoi-nghiep-2027",
    }),
  }),
  response: { status: 302, description: "Chuyển tới nhà cung cấp OIDC" },
  errors: ["SERVICE_NOT_READY"],
});

export const oidcCallbackEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/auth/oidc/{provider}/callback",
  operationId: "API-02",
  summary: "Đăng nhập OIDC — nhận kết quả, tạo phiên",
  description: [
    "Đối chiếu `state` với cookie `ud_oidc`, đổi `code` lấy ID Token (kiểm nonce, PKCE), rồi tạo hoặc cập nhật tài khoản.",
    "Cấp `verificationStatus = DOMAIN_VERIFIED`, trường và `schoolEmail` chỉ khi `email_verified = true` và tên miền email có trong danh sách tên miền đang kích hoạt (QT1).",
    "Thành công: đặt cookie `ud_session` (HttpOnly, SameSite=Lax) rồi chuyển 302 về `returnTo`; nếu chưa đồng ý điều khoản hiện hành thì chuyển tới `/login?step=consent&returnTo=...`.",
    "Người dùng hủy ở trang nhà cung cấp: chuyển 302 tới `/login?error=<mã lỗi OAuth>`.",
  ].join("\n\n"),
  tags: TAGS,
  params: providerParams,
  query: z.object({
    code: z.string().max(4096).optional(),
    state: z.string().max(512).optional(),
    error: z.string().max(256).optional().meta({
      description: "Mã lỗi OAuth do nhà cung cấp trả, ví dụ `access_denied` khi người dùng hủy.",
    }),
  }),
  response: { status: 302, description: "Chuyển về returnTo hoặc màn hình chấp thuận" },
  errors: [
    "OIDC_STATE_MISMATCH",
    "EMAIL_NOT_VERIFIED_BY_PROVIDER",
    "CONFLICT",
    "SERVICE_NOT_READY",
  ],
});

const consentSchema = z.object({
  purpose: z.enum(CONSENT_PURPOSES),
  policyVersion: z.string().meta({ example: CONSENT_POLICY_VERSION }),
  grantedAt: z.string().meta({ format: "date-time", example: "2026-12-09T03:00:00.000Z" }),
});

export const createConsentsEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/auth/consents",
  operationId: "API-03",
  summary: "Ghi nhận chấp thuận xử lý dữ liệu cá nhân",
  description: [
    "Ghi `consent_records` cho từng mục đích ở phiên bản điều khoản hiện hành (QT12). Gửi lại mục đích đã đồng ý không tạo bản ghi mới.",
    "Cần cookie `ud_session` và header `X-CSRF-Token`.",
  ].join("\n\n"),
  tags: TAGS,
  body: z.object({
    purposes: z
      .array(z.enum(CONSENT_PURPOSES))
      .min(1)
      .max(CONSENT_PURPOSES.length)
      .meta({ description: "Mục đích người dùng đồng ý.", example: ["CORE_PROCESSING"] }),
    termsVersion: z.literal(CONSENT_POLICY_VERSION).meta({
      description: "Phiên bản điều khoản người dùng đã đọc; phải là phiên bản hiện hành.",
    }),
  }),
  response: {
    status: 201,
    description: "Các chấp thuận đang hiệu lực của người dùng ở phiên bản điều khoản hiện hành",
    schema: z.object({ consents: z.array(consentSchema) }),
  },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID", "ACCOUNT_SUSPENDED"],
});
