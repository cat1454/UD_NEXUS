// Đăng nhập giả lập cho máy cá nhân, CI và test E2E (T-014, ADR-13): chọn tài khoản mẫu đã seed
// (`provider_subject = seed:<khóa>`, T-011) thay vì đi qua Google. Phiên tạo bằng đúng hàm của luồng
// OIDC nên thời hạn theo vai trò và phạm vi SUSPENDED_APPEAL_ONLY giống hệt đăng nhập thật.
import { BlockList, isIP } from "node:net";

import { ApiError, isConsentRequired, sanitizeReturnTo, sessionScopeOf } from "@ud-nexus/core";

import type { ApiHandler } from "@/lib/api/route";

import { LOCAL_HOSTNAMES } from "@/lib/local-hostnames";
import { serializeCookie } from "./cookies";
import type { devLoginEndpoint, listDevAccountsEndpoint } from "./endpoints";
import { LOGIN_PAGE_PATH, resolvePostLoginTarget, type AuthDeps } from "./handlers";
import { SESSION_COOKIE, createSession } from "./session";

/** Tiền tố provider_subject của tài khoản mẫu (packages/db/src/seed/demo-accounts.ts). */
export const SEED_SUBJECT_PREFIX = "seed:";
const SEED_AUTH_PROVIDER = "GOOGLE";
const NO_STORE = { "cache-control": "no-store" } as const;

/** Header chỉ do proxy hoặc CDN thêm vào; có mặt là request không gửi thẳng tới Web. */
const PROXY_ONLY_HEADERS = ["forwarded", "cf-connecting-ip", "true-client-ip"] as const;
const IPV4_MAPPED_PREFIX = "::ffff:";

/** Loopback và dải riêng (máy cá nhân, mạng bridge của Docker); IP công khai không thuộc đây. */
const LOCAL_NETWORKS = new BlockList();
for (const [network, prefix] of [
  ["127.0.0.0", 8],
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
] as const) {
  LOCAL_NETWORKS.addSubnet(network, prefix, "ipv4");
}
LOCAL_NETWORKS.addAddress("::1", "ipv6");
LOCAL_NETWORKS.addSubnet("fc00::", 7, "ipv6");
LOCAL_NETWORKS.addSubnet("fe80::", 10, "ipv6");

function isLocalAddress(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  const address =
    lower.startsWith(IPV4_MAPPED_PREFIX) && isIP(lower.slice(IPV4_MAPPED_PREFIX.length)) === 4
      ? lower.slice(IPV4_MAPPED_PREFIX.length)
      : lower;
  const family = isIP(address);
  if (family === 0) return false;
  return LOCAL_NETWORKS.check(address, family === 4 ? "ipv4" : "ipv6");
}

function isLocalHost(host: string): boolean {
  try {
    return LOCAL_HOSTNAMES.has(new URL(`http://${host.trim()}`).hostname);
  } catch {
    return false;
  }
}

/**
 * Request gửi thẳng từ máy cục bộ hoặc mạng Docker, không qua proxy công khai. WEB_ORIGIN là
 * localhost chưa đủ: ai đó đưa Compose ra Internet qua proxy mà quên đổi WEB_ORIGIN thì người ngoài
 * chọn được tài khoản admin mẫu. Next tự đặt X-Forwarded-For là IP của socket khi chưa có; proxy thì
 * nối thêm IP thật của người gọi, nên chỉ cần một IP công khai hay một Host lạ là chặn.
 */
export function isLocalRequest(headers: Headers, url: string): boolean {
  if (PROXY_ONLY_HEADERS.some((name) => headers.has(name))) return false;

  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor !== null && !forwardedFor.split(",").every(isLocalAddress)) return false;
  const realIp = headers.get("x-real-ip");
  if (realIp !== null && !isLocalAddress(realIp)) return false;

  const forwardedHost = headers.get("x-forwarded-host");
  if (forwardedHost !== null && !forwardedHost.split(",").every(isLocalHost)) return false;
  return isLocalHost(headers.get("host") ?? new URL(url).host);
}

/**
 * Tắt, hoặc request không đến từ máy cục bộ, thì trả 404 như đường dẫn không tồn tại, không cho
 * biết tính năng có mặt.
 */
function requireDevLogin(deps: AuthDeps, request: Request): void {
  if (!deps.config().isDevLoginEnabled || !isLocalRequest(request.headers, request.url)) {
    throw new ApiError("NOT_FOUND");
  }
}

export function createListDevAccountsHandler(
  deps: AuthDeps,
): ApiHandler<typeof listDevAccountsEndpoint> {
  return async ({ request }) => {
    requireDevLogin(deps, request);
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
    requireDevLogin(deps, request);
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
    const returnTo = resolvePostLoginTarget(
      sanitizeReturnTo(body.returnTo),
      user.systemRole,
      user.accountStatus,
    );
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
