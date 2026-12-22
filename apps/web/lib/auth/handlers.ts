// Bộ xử lý API-01 đến API-05. Phụ thuộc (CSDL, nhà cung cấp OIDC, đồng hồ) truyền vào để test
// thay được; route.ts dùng `defaultAuthDeps`.
import { timingSafeEqual } from "node:crypto";

import {
  ApiError,
  DEFAULT_RETURN_TO,
  isConsentRequired,
  sanitizeReturnTo,
  sessionScopeOf,
} from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import { errorResponse, type ApiHandler } from "@/lib/api/route";

import type { AuthConfig } from "./config";
import { grantConsents } from "./consents";
import { clearCookie, readCookie, serializeCookie } from "./cookies";
import type {
  createConsentsEndpoint,
  getSessionEndpoint,
  logoutEndpoint,
  oidcCallbackEndpoint,
  oidcStartEndpoint,
} from "./endpoints";
import { completeOidcLogin, requireVerifiedEmail } from "./oidc-login";
import { OidcCheckFailedError, type OidcProvider, type OidcProviderName } from "./oidc-provider";
import {
  OIDC_TRANSACTION_COOKIE,
  OIDC_TRANSACTION_COOKIE_PATH,
  OIDC_TRANSACTION_TTL_SECONDS,
  decodeOidcTransaction,
  encodeOidcTransaction,
  oidcTransactionKey,
  type OidcTransaction,
} from "./oidc-transaction";
import { authenticate, requireSession } from "./guard";
import { SESSION_COOKIE, createSession, deriveCsrfToken, revokeSession } from "./session";

/** Màn hình đăng nhập và chấp thuận (SC-05, T-040). */
export const LOGIN_PAGE_PATH = "/login";

/**
 * Trang đích sau khi đăng nhập. Giữ nguyên `returnTo` cụ thể (vd. chi tiết cuộc thi, lời mời đội);
 * nếu về mặc định `/` thì sinh viên vào thẳng `/feed`, tài khoản bị đình chỉ về `/login`.
 */
export function resolvePostLoginTarget(
  returnTo: string,
  systemRole: string,
  accountStatus: string,
): string {
  if (returnTo !== DEFAULT_RETURN_TO) return returnTo;
  if (accountStatus === "SUSPENDED") return LOGIN_PAGE_PATH;
  if (systemRole === "STUDENT") return "/feed";
  return DEFAULT_RETURN_TO;
}

export interface AuthDeps {
  readonly config: () => AuthConfig;
  readonly prisma: () => PrismaClient;
  /** `null` khi nhà cung cấp chưa được cấu hình. */
  readonly provider: (name: OidcProviderName) => OidcProvider | null;
  readonly now: () => Date;
}

export function createOidcStartHandler(deps: AuthDeps): ApiHandler<typeof oidcStartEndpoint> {
  return async ({ params, query }) => {
    const provider = requireProvider(deps, params.provider);
    const config = deps.config();
    const { url, checks } = await provider.createAuthorizationRequest();
    const transaction: OidcTransaction = {
      ...checks,
      provider: params.provider,
      returnTo: sanitizeReturnTo(query.returnTo),
      startedAt: deps.now().getTime(),
    };
    return redirect(url.toString(), [
      serializeCookie(
        OIDC_TRANSACTION_COOKIE,
        encodeOidcTransaction(transaction, transactionKey(config, params.provider)),
        {
          path: OIDC_TRANSACTION_COOKIE_PATH,
          secure: config.secureCookies,
          maxAgeSeconds: OIDC_TRANSACTION_TTL_SECONDS,
        },
      ),
    ]);
  };
}

export function createOidcCallbackHandler(deps: AuthDeps): ApiHandler<typeof oidcCallbackEndpoint> {
  const callback: ApiHandler<typeof oidcCallbackEndpoint> = async ({ params, query, request }) => {
    const provider = requireProvider(deps, params.provider);
    const config = deps.config();
    const now = deps.now();
    const transaction = requireTransaction(request, config, params.provider, query.state, now);
    const clearTransaction = clearCookie(OIDC_TRANSACTION_COOKIE, {
      path: OIDC_TRANSACTION_COOKIE_PATH,
      secure: config.secureCookies,
    });

    if (query.error !== undefined) {
      const reason = /^[a-z_]{1,64}$/.test(query.error) ? query.error : "oidc_error";
      return redirect(absolute(config, loginErrorPath(reason, transaction)), [clearTransaction]);
    }
    if (query.code === undefined) throw new ApiError("OIDC_STATE_MISMATCH");

    const identity = await provider
      .completeAuthorization(new URL(request.url).searchParams, transaction)
      .catch((error: unknown) => {
        throw error instanceof OidcCheckFailedError
          ? new ApiError("OIDC_STATE_MISMATCH", { cause: error })
          : error;
      });

    const verified = requireVerifiedEmail(identity);
    const prisma = deps.prisma();
    const login = await completeOidcLogin(prisma, verified, now);
    const session = await createSession(prisma, {
      userId: login.userId,
      systemRole: login.systemRole,
      userAgent: request.headers.get("user-agent"),
      now,
    });

    const destination = resolvePostLoginTarget(
      transaction.returnTo,
      login.systemRole,
      login.accountStatus,
    );
    const target = login.consentRequired
      ? `${LOGIN_PAGE_PATH}?step=consent&returnTo=${encodeURIComponent(destination)}`
      : destination;
    return redirect(absolute(config, target), [
      clearTransaction,
      serializeCookie(SESSION_COOKIE, session.token, {
        path: "/",
        secure: config.secureCookies,
        // Không dùng expiresAt: gia hạn trượt (T-015) đẩy mốc đó về sau trong CSDL mà không đặt lại
        // cookie, nên cookie sẽ hết trước phiên. Máy chủ vẫn từ chối phiên quá hạn trượt hoặc nhàn rỗi.
        expires: session.absoluteExpiresAt,
      }),
    ]);
  };

  return async (context) => {
    try {
      return await callback(context);
    } catch (error) {
      const { params, query, request } = context;
      if (!isBrowserNavigation(request) || !(error instanceof ApiError)) throw error;
      const code = error.errorCode;
      if (
        code !== "OIDC_STATE_MISMATCH" &&
        code !== "EMAIL_NOT_VERIFIED_BY_PROVIDER" &&
        code !== "CONFLICT"
      )
        throw error;
      const config = deps.config();
      const transaction = findTransaction(
        request,
        config,
        params.provider,
        query.state,
        deps.now(),
      );
      // Chỉ xóa cookie khi chính giao dịch của tab hiện tại (khớp state) thất bại; không xóa của tab khác.
      const cookies =
        transaction === null
          ? []
          : [
              clearCookie(OIDC_TRANSACTION_COOKIE, {
                path: OIDC_TRANSACTION_COOKIE_PATH,
                secure: config.secureCookies,
              }),
            ];
      return redirect(absolute(config, loginErrorPath(code.toLowerCase(), transaction)), cookies);
    }
  };
}

export function createConsentsHandler(deps: AuthDeps): ApiHandler<typeof createConsentsEndpoint> {
  return async ({ body, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now);
    const consents = await grantConsents(prisma, session.userId, body.purposes, now);
    return Response.json(
      {
        consents: consents.map((consent) => ({
          purpose: consent.purpose,
          termsVersion: consent.policyVersion,
          grantedAt: consent.grantedAt.toISOString(),
        })),
      },
      { status: 201 },
    );
  };
}

export function createGetSessionHandler(deps: AuthDeps): ApiHandler<typeof getSessionEndpoint> {
  return async ({ request }) => {
    const prisma = deps.prisma();
    const { session, token } = await authenticate(prisma, request, deps.now(), {
      allowSuspended: true,
    });
    const { user } = session;
    const [organizerUnits, consents] = await Promise.all([
      prisma.organizerMember.findMany({
        where: { userId: user.id, revokedAt: null },
        select: { organizerUnitId: true, role: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.consentRecord.findMany({
        where: { userId: user.id },
        select: { purpose: true, policyVersion: true, withdrawnAt: true },
      }),
    ]);
    return Response.json(
      {
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          universityId: user.universityId,
          schoolEmail: user.schoolEmail,
        },
        roles: { system: user.systemRole, organizerUnits },
        verificationStatus: user.verificationStatus,
        accountStatus: user.accountStatus,
        sessionScope: sessionScopeOf(user.accountStatus),
        csrfToken: deriveCsrfToken(token),
        expiresAt: session.expiresAt.toISOString(),
        idleTimeoutMinutes: session.idleTimeoutMinutes,
        // Phiên hạn chế không gọi được API-03, nên không đẩy người bị khóa tới màn hình chấp thuận.
        consentRequired: user.accountStatus !== "SUSPENDED" && isConsentRequired(consents),
      },
      { headers: { "cache-control": "no-store" } },
    );
  };
}

export function createLogoutHandler(deps: AuthDeps): ApiHandler<typeof logoutEndpoint> {
  return async ({ request, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const clearSessionCookie = clearCookie(SESSION_COOKIE, {
      path: "/",
      secure: deps.config().secureCookies,
    });
    try {
      const { session } = await authenticate(prisma, request, now, { allowSuspended: true });
      await revokeSession(prisma, session.id, "LOGOUT", now);
    } catch (error) {
      // Phiên đã chết thì không còn gì để thu hồi, nhưng vẫn xóa cookie để trình duyệt khỏi giữ tới trần
      // tuyệt đối. Không cần CSRF vì xóa cookie của chính trình duyệt không thay đổi dữ liệu nào.
      if (!(error instanceof ApiError) || error.errorCode !== "UNAUTHENTICATED") throw error;
      const response = errorResponse(error, request, correlationId);
      response.headers.append("set-cookie", clearSessionCookie);
      response.headers.set("cache-control", "no-store");
      return response;
    }
    const headers = new Headers({ "cache-control": "no-store" });
    headers.append("set-cookie", clearSessionCookie);
    return new Response(null, { status: 204, headers });
  };
}

function requireProvider(deps: AuthDeps, name: OidcProviderName): OidcProvider {
  const provider = deps.provider(name);
  if (provider === null) {
    throw new ApiError("SERVICE_NOT_READY", {
      message: "Máy chủ chưa cấu hình đăng nhập với nhà cung cấp này.",
      hint: "Dùng đăng nhập giả lập ở môi trường phát triển, hoặc báo Quản trị viên cấu hình OAuth client.",
    });
  }
  return provider;
}

/** So sánh hai chuỗi bí mật với thời gian không phụ thuộc vị trí ký tự khác nhau. */
function sameSecret(provided: string | undefined, expected: string): boolean {
  if (provided === undefined) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Trang đăng nhập kèm mã lỗi. Giữ `returnTo` (đã lọc khi giải mã cookie) để lần thử lại về đúng đích;
 * không có giao dịch hợp lệ thì bỏ, vì cookie có thể của tab khác.
 */
function loginErrorPath(error: string, transaction: OidcTransaction | null): string {
  const query = new URLSearchParams({ error });
  if (transaction !== null && transaction.returnTo !== DEFAULT_RETURN_TO) {
    query.set("returnTo", transaction.returnTo);
  }
  return `${LOGIN_PAGE_PATH}?${query}`;
}

/** Giao dịch trong cookie `ud_oidc` (đúng chữ ký, còn hạn, cùng nhà cung cấp) và khớp state, hoặc `null`. */
function findTransaction(
  request: Request,
  config: AuthConfig,
  provider: OidcProviderName,
  state: string | undefined,
  now: Date,
): OidcTransaction | null {
  const transaction = decodeOidcTransaction(
    readCookie(request, OIDC_TRANSACTION_COOKIE),
    now,
    transactionKey(config, provider),
  );
  const isValid =
    transaction !== null &&
    transaction.provider === provider &&
    sameSecret(state, transaction.state);
  return isValid ? transaction : null;
}

function requireTransaction(...args: Parameters<typeof findTransaction>): OidcTransaction {
  const transaction = findTransaction(...args);
  if (transaction === null) throw new ApiError("OIDC_STATE_MISMATCH");
  return transaction;
}

/** Khóa ký cookie `ud_oidc` của nhà cung cấp; chỉ gọi sau `requireProvider` (đã có client). */
function transactionKey(config: AuthConfig, provider: OidcProviderName): Buffer {
  if (config.google === null) throw new ApiError("SERVICE_NOT_READY");
  switch (provider) {
    case "google":
      return oidcTransactionKey(config.google.clientSecret);
  }
}

/**
 * Nhận diện điều hướng trình duyệt (kể cả WebView Zalo/Messenger hoặc proxy bỏ `Sec-Fetch-Mode`
 * nhưng vẫn gửi `Accept: text/html`), tránh trả JSON thô cho người dùng cuối.
 */
function isBrowserNavigation(request: Request): boolean {
  const mode = request.headers.get("sec-fetch-mode");
  if (mode !== null) return mode === "navigate";
  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/html");
}

function absolute(config: AuthConfig, path: string): string {
  return new URL(path, config.webOrigin).toString();
}

function redirect(location: string, cookies: readonly string[]): Response {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(null, { status: 302, headers });
}
