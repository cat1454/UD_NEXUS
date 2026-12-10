// Đăng nhập giả lập cho máy cá nhân, CI và test E2E (T-014, ADR-13): chọn tài khoản mẫu đã seed
// (`provider_subject = seed:<khóa>`, T-011) thay vì đi qua Google. Phiên tạo bằng đúng hàm của luồng
// OIDC nên thời hạn theo vai trò và phạm vi SUSPENDED_APPEAL_ONLY giống hệt đăng nhập thật.
import { ApiError, isConsentRequired, sanitizeReturnTo, sessionScopeOf } from "@ud-nexus/core";

import type { ApiHandler } from "@/lib/api/route";

import { serializeCookie } from "./cookies";
import type { devLoginEndpoint, listDevAccountsEndpoint } from "./endpoints";
import { LOGIN_PAGE_PATH, type AuthDeps } from "./handlers";
import { SESSION_COOKIE, createSession } from "./session";

/** Tiền tố provider_subject của tài khoản mẫu (packages/db/src/seed/demo-accounts.ts). */
export const SEED_SUBJECT_PREFIX = "seed:";
const SEED_AUTH_PROVIDER = "GOOGLE";
const NO_STORE = { "cache-control": "no-store" } as const;

/** Tắt thì trả 404 như đường dẫn không tồn tại, không cho biết tính năng có mặt. */
function requireDevLogin(deps: AuthDeps): void {
  if (!deps.config().isDevLoginEnabled) throw new ApiError("NOT_FOUND");
}

export function createListDevAccountsHandler(
  deps: AuthDeps,
): ApiHandler<typeof listDevAccountsEndpoint> {
  return async () => {
    requireDevLogin(deps);
    const users = await deps.prisma().user.findMany({
      where: {
        authProvider: SEED_AUTH_PROVIDER,
        providerSubject: { startsWith: SEED_SUBJECT_PREFIX },
        anonymizedAt: null,
      },
      select: {
        providerSubject: true,
        email: true,
        fullName: true,
        systemRole: true,
        accountStatus: true,
        verificationStatus: true,
      },
      orderBy: { providerSubject: "asc" },
    });
    const accounts = users.map(({ providerSubject, ...user }) => ({
      account: providerSubject.slice(SEED_SUBJECT_PREFIX.length),
      ...user,
    }));
    return Response.json({ accounts }, { headers: NO_STORE });
  };
}

export function createDevLoginHandler(deps: AuthDeps): ApiHandler<typeof devLoginEndpoint> {
  return async ({ body, request }) => {
    requireDevLogin(deps);
    const config = deps.config();
    // Chống login CSRF: trang khác không được đăng nhập trình duyệt của người dùng vào tài khoản mẫu.
    const origin = request.headers.get("origin");
    if (origin !== null && origin !== config.webOrigin) {
      throw new ApiError("FORBIDDEN", {
        message: "Đăng nhập giả lập chỉ nhận request từ chính trang web.",
        hint: `Gọi từ ${config.webOrigin}.`,
      });
    }

    const prisma = deps.prisma();
    const now = deps.now();
    const user = await prisma.user.findUnique({
      where: {
        authProvider_providerSubject: {
          authProvider: SEED_AUTH_PROVIDER,
          providerSubject: `${SEED_SUBJECT_PREFIX}${body.account}`,
        },
      },
      select: { id: true, systemRole: true, accountStatus: true, anonymizedAt: true },
    });
    if (user === null || user.anonymizedAt !== null) {
      throw new ApiError("NOT_FOUND", {
        message: `Không có tài khoản mẫu "${body.account}".`,
        hint: "Chạy `pnpm --filter @ud-nexus/db db:seed` với SEED_DEMO_ACCOUNTS=true, rồi xem danh sách bằng GET /api/v1/auth/dev-login.",
      });
    }

    const consents = await prisma.consentRecord.findMany({
      where: { userId: user.id },
      select: { purpose: true, policyVersion: true, withdrawnAt: true },
    });
    const session = await createSession(prisma, {
      userId: user.id,
      systemRole: user.systemRole,
      userAgent: request.headers.get("user-agent"),
      now,
    });

    // Như luồng OIDC: tài khoản bị khóa không gọi được API-03 nên không đưa tới màn hình chấp thuận.
    const consentRequired = user.accountStatus !== "SUSPENDED" && isConsentRequired(consents);
    const returnTo = sanitizeReturnTo(body.returnTo);
    const redirectTo = consentRequired
      ? `${LOGIN_PAGE_PATH}?step=consent&returnTo=${encodeURIComponent(returnTo)}`
      : returnTo;

    const headers = new Headers(NO_STORE);
    headers.append(
      "set-cookie",
      serializeCookie(SESSION_COOKIE, session.token, {
        path: "/",
        secure: config.secureCookies,
        expires: session.absoluteExpiresAt,
      }),
    );
    return Response.json(
      {
        userId: user.id,
        systemRole: user.systemRole,
        accountStatus: user.accountStatus,
        sessionScope: sessionScopeOf(user.accountStatus),
        consentRequired,
        redirectTo,
      },
      { headers },
    );
  };
}
