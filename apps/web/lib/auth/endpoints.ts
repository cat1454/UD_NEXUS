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
    "Giới hạn 10 lần/phút/IP; vượt ngưỡng trả 429 RATE_LIMITED kèm `retryAfterSeconds` và header `Retry-After`.",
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
  errors: ["SERVICE_NOT_READY", "RATE_LIMITED"],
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
    "Khi trình duyệt điều hướng (Sec-Fetch-Mode: navigate), lỗi OIDC_STATE_MISMATCH, EMAIL_NOT_VERIFIED_BY_PROVIDER và CONFLICT chuyển 302 về `/login?error=<mã viết thường>`. Client API nhận lỗi JSON.",
    "Người dùng hủy ở trang nhà cung cấp: chuyển 302 tới `/login?error=<mã lỗi OAuth>`.",
    "Đường dẫn lỗi kèm `returnTo` đã lọc khi giao dịch trong cookie `ud_oidc` hợp lệ và khớp `state`, để lần thử lại về đúng trang.",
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
  termsVersion: z.string().meta({ example: CONSENT_POLICY_VERSION }),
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

const sessionUserSchema = z.object({
  id: z.uuid(),
  email: z.string().meta({ example: "sv.a@vku.udn.vn" }),
  fullName: z.string().meta({ example: "Nguyễn Văn A" }),
  universityId: z.uuid().nullable(),
  schoolEmail: z.string().nullable(),
});

const sessionRolesSchema = z.object({
  system: z.enum(["STUDENT", "STAFF", "ADMIN"]).meta({ description: "users.system_role" }),
  organizerUnits: z
    .array(
      z.object({
        organizerUnitId: z.uuid(),
        role: z.enum(["LEAD", "COLLABORATOR"]),
      }),
    )
    .meta({
      description:
        "Vai trò BTC theo đơn vị (organizer_members chưa thu hồi). Vai trò Giám khảo, Cố vấn theo phạm vi do T-029 bổ sung.",
    }),
});

export const getSessionEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/auth/session",
  operationId: "API-04",
  summary: "Xem phiên hiện tại và lấy mã CSRF",
  description: [
    "Trả thông tin người dùng của phiên và mã `csrfToken` để gửi trong header `X-CSRF-Token` ở mọi request ghi.",
    "Mỗi request đã đăng nhập đều gia hạn trượt theo vai trò (D01): Admin, BTC, Giám khảo, Cố vấn (`STAFF`) hết phiên sau 30 phút không hoạt động và tối đa 12 giờ; sinh viên trượt 7 ngày, tối đa 30 ngày. `expiresAt` là hạn sau lần gia hạn này.",
    "Tài khoản `SUSPENDED` nhận `sessionScope = SUSPENDED_APPEAL_ONLY`: chỉ gọi được API-04, API-05, API-71, API-72 (QT1).",
  ].join("\n\n"),
  tags: TAGS,
  response: {
    status: 200,
    description: "Phiên hiện tại",
    schema: z.object({
      user: sessionUserSchema,
      roles: sessionRolesSchema,
      verificationStatus: z.enum(["DOMAIN_VERIFIED", "UNVERIFIED", "MANUALLY_VERIFIED"]),
      accountStatus: z.enum(["ACTIVE", "ANON_RESTRICTED", "SUSPENDED"]),
      sessionScope: z.enum(["FULL", "SUSPENDED_APPEAL_ONLY"]),
      csrfToken: z.string().meta({ description: "Gửi trong header `X-CSRF-Token`." }),
      expiresAt: z.string().meta({ format: "date-time" }),
      idleTimeoutMinutes: z.number().int().nullable().meta({
        description: "30 với Admin/STAFF (tự đăng xuất khi không hoạt động); `null` với sinh viên.",
      }),
      consentRequired: z.boolean().meta({
        description: "Chưa đồng ý điều khoản hiện hành: giao diện chuyển tới màn hình chấp thuận.",
      }),
    }),
  },
  errors: ["UNAUTHENTICATED"],
});

export const logoutEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/auth/logout",
  operationId: "API-05",
  summary: "Đăng xuất",
  description: [
    "Thu hồi phiên hiện tại (`revoked_reason = LOGOUT`, gồm cả phiên hạn chế SUSPENDED_APPEAL_ONLY) và xóa cookie `ud_session`.",
    "Phiên đã hết hạn, đã thu hồi hoặc không tồn tại trả 401 nhưng vẫn xóa cookie `ud_session` để trình duyệt không giữ cookie chết.",
    "Cần cookie `ud_session` và header `X-CSRF-Token`.",
  ].join("\n\n"),
  tags: TAGS,
  response: { status: 204, description: "Đã đăng xuất" },
  errors: ["UNAUTHENTICATED", "CSRF_INVALID"],
});

const DEV_LOGIN_DESCRIPTION =
  "Chỉ có khi `WEB_ORIGIN` là localhost, và ở `NODE_ENV=production` phải đặt thêm `DEV_LOGIN_ENABLED=true` (CI, Docker Compose trên máy cá nhân). Staging và production luôn trả 404 NOT_FOUND như đường dẫn không tồn tại (T-014, ADR-13).";

const devAccountSchema = z.object({
  account: z
    .string()
    .meta({ description: "Khóa tài khoản mẫu (`seed:<account>`).", example: "sv-vku" }),
  email: z.string(),
  fullName: z.string(),
  systemRole: z.enum(["STUDENT", "STAFF", "ADMIN"]),
  accountStatus: z.enum(["ACTIVE", "ANON_RESTRICTED", "SUSPENDED"]),
  verificationStatus: z.enum(["DOMAIN_VERIFIED", "UNVERIFIED", "MANUALLY_VERIFIED"]),
});

export const listDevAccountsEndpoint = defineEndpoint({
  method: "get",
  path: "/api/v1/auth/dev-login",
  summary: "Đăng nhập giả lập — danh sách tài khoản mẫu",
  description: [
    "Liệt kê tài khoản mẫu đã seed (`pnpm --filter @ud-nexus/db db:seed` với `SEED_DEMO_ACCOUNTS=true`) để chọn vai trò khi thử.",
    DEV_LOGIN_DESCRIPTION,
  ].join("\n\n"),
  tags: TAGS,
  response: {
    status: 200,
    description: "Tài khoản mẫu có trong CSDL",
    schema: z.object({ accounts: z.array(devAccountSchema) }),
  },
  errors: ["NOT_FOUND"],
});

export const devLoginEndpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/auth/dev-login",
  summary: "Đăng nhập giả lập bằng tài khoản mẫu",
  description: [
    "Tạo phiên cho tài khoản mẫu như khi đăng nhập Google: cùng thời hạn theo vai trò (D01), tài khoản `SUSPENDED` chỉ nhận phiên hạn chế `SUSPENDED_APPEAL_ONLY` nên các API khác trả 403 ACCOUNT_SUSPENDED.",
    "Đặt cookie `ud_session` rồi trả thông tin phiên; giao diện tự chuyển tới `redirectTo`. Header `Origin` khác `WEB_ORIGIN` bị từ chối để trang lạ không đăng nhập hộ trình duyệt.",
    DEV_LOGIN_DESCRIPTION,
  ].join("\n\n"),
  tags: TAGS,
  body: z.object({
    account: z
      .string()
      .regex(/^[a-z0-9-]{1,64}$/)
      .meta({ description: "Khóa tài khoản mẫu, lấy từ GET cùng đường dẫn.", example: "admin" }),
    returnTo: z.string().max(2048).optional().meta({
      description: "Đường dẫn nội bộ để quay lại; giá trị không hợp lệ bị thay bằng `/`.",
    }),
  }),
  response: {
    status: 200,
    description: "Đã tạo phiên",
    schema: z.object({
      userId: z.string(),
      systemRole: z.enum(["STUDENT", "STAFF", "ADMIN"]),
      accountStatus: z.enum(["ACTIVE", "ANON_RESTRICTED", "SUSPENDED"]),
      sessionScope: z.enum(["FULL", "SUSPENDED_APPEAL_ONLY"]),
      consentRequired: z.boolean(),
      redirectTo: z.string(),
    }),
  },
  errors: ["NOT_FOUND", "FORBIDDEN"],
});
