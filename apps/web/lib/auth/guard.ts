// Xác thực và phân quyền người gọi cho Route Handler. Quyết định phân quyền nằm ở `decideAccess` của
// @ud-nexus/core (N14, T-029), quyền theo phạm vi đọc bằng `findAccessGrants` của @ud-nexus/db; cả hai
// dùng chung với Realtime.
import {
  ApiError,
  NO_SCOPED_GRANTS,
  assertAccess,
  isAnonRestricted,
  type AccessGrants,
  type AccessRule,
  type Principal,
} from "@ud-nexus/core";
import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";

import { bindActor } from "@/lib/api/telemetry";
import { enforceAccountWriteLimit } from "@/lib/security/account-write-limit";
import { readCookie } from "./cookies";
import {
  CSRF_HEADER,
  SESSION_COOKIE,
  findActiveSession,
  isCsrfTokenValid,
  touchSession,
  type ActiveSession,
} from "./session";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ADMIN_ONLY: AccessRule = { scope: "system", systemRoles: ["ADMIN"] };

// Các route cũ kiểm CSRF trước khi từ chối phiên hạn chế. QT13 yêu cầu
// kiểm tài khoản trước CSRF. Hai chính sách loại trừ nhau ngay tại nơi gọi.
export type RequireSessionOptions =
  | { readonly allowSuspended?: boolean; readonly requireActive?: false }
  | { readonly requireActive: true; readonly allowSuspended?: never };

export function activeAccountError(
  user: Pick<ActiveSession["user"], "accountStatus" | "anonRestrictedUntil">,
  now: Date,
) {
  if (user.accountStatus === "ANON_RESTRICTED") {
    return isAnonRestricted(user, now) ? "ANON_RESTRICTED" : null;
  }
  return user.accountStatus === "ACTIVE" ? null : "ACCOUNT_SUSPENDED";
}

export interface AuthenticatedRequest {
  readonly session: ActiveSession;
  /** Token phiên trong cookie; dùng để suy ra lại mã CSRF (API-04). Không ghi log, không trả về. */
  readonly token: string;
}

/**
 * Kiểm phiên của người gọi rồi gia hạn trượt (D01).
 * - Thiếu cookie, phiên thu hồi/hết hạn, tài khoản đã ẩn danh hóa: 401 UNAUTHENTICATED.
 * - Request thay đổi dữ liệu thiếu hoặc sai X-CSRF-Token: 403 CSRF_INVALID.
 * - Tài khoản SUSPENDED: 403 ACCOUNT_SUSPENDED, trừ route bật `allowSuspended`.
 * - Quá 300 request ghi/phút: 429 RATE_LIMITED.
 */
export async function authenticate(
  prisma: PrismaClient,
  request: Request,
  now: Date,
  options: RequireSessionOptions = {},
): Promise<AuthenticatedRequest> {
  const token = readCookie(request, SESSION_COOKIE);
  const found =
    token === undefined || token === "" ? null : await findActiveSession(prisma, token, now);
  if (token === undefined || found === null || found.user.anonymizedAt !== null) {
    throw new ApiError("UNAUTHENTICATED");
  }
  // Gắn actor ngay khi xác định được phiên hợp lệ để log cảnh báo 403 (CSRF/SUSPENDED) vẫn truy vết được.
  bindActor(request, found.user.id);

  const accountError = options.requireActive
    ? activeAccountError(found.user, now)
    : found.user.accountStatus === "SUSPENDED" && !options.allowSuspended
      ? "ACCOUNT_SUSPENDED"
      : null;
  const isWrite = !SAFE_METHODS.has(request.method.toUpperCase());
  const csrfError =
    isWrite && !isCsrfTokenValid(request.headers.get(CSRF_HEADER), found.csrfSecretHash)
      ? "CSRF_INVALID"
      : null;
  // Cùng thứ tự kiểm tra. Chỉ khác lỗi được ưu tiên khi cả hai điều kiện cùng sai.
  const error = options.requireActive ? (accountError ?? csrfError) : (csrfError ?? accountError);
  if (error) throw new ApiError(error);
  if (isWrite) await enforceAccountWriteLimit(request, found.user.id);
  const session = await touchSession(prisma, found, now);
  if (session === null) throw new ApiError("UNAUTHENTICATED");
  return { session, token };
}

/** Như {@link authenticate} nhưng chỉ trả phiên. */
export async function requireSession(
  prisma: PrismaClient,
  request: Request,
  now: Date,
  options: RequireSessionOptions = {},
): Promise<ActiveSession> {
  const { session } = await authenticate(prisma, request, now, options);
  return session;
}

/**
 * Đọc phiên đăng nhập tùy chọn cho endpoint công khai (ví dụ API-16).
 * Trả `null` khi thiếu cookie, phiên không hợp lệ/hết hạn hoặc tài khoản đã ẩn danh hóa.
 * Nếu có cookie phiên hợp lệ nhưng tài khoản đang bị khóa (`SUSPENDED`), ném `403 ACCOUNT_SUSPENDED` (QT1).
 */
export async function optionalSession(
  prisma: PrismaClient,
  request: Request,
  now: Date,
): Promise<ActiveSession | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (token === undefined || token === "") {
    return null;
  }
  const found = await findActiveSession(prisma, token, now);
  if (found === null || found.user.anonymizedAt !== null) {
    return null;
  }
  bindActor(request, found.user.id);
  if (found.user.accountStatus === "SUSPENDED") {
    throw new ApiError("ACCOUNT_SUSPENDED");
  }
  return touchSession(prisma, found, now);
}

/** Yêu cầu phiên đăng nhập hợp lệ có `system_role = ADMIN`; vai trò khác nhận 403 FORBIDDEN. */
export async function requireAdminSession(
  prisma: PrismaClient,
  request: Request,
  now: Date,
): Promise<ActiveSession> {
  const { session } = await requireAccess(prisma, request, now, ADMIN_ONLY);
  return session;
}

export interface AuthorizedRequest {
  readonly session: ActiveSession;
  readonly principal: Principal;
}

/**
 * Xác thực như {@link requireSession} rồi tra quyền theo phạm vi của người gọi. Dùng khi quy tắc phụ
 * thuộc tài nguyên phải đọc từ CSDL trước (ví dụ đơn vị chủ quản của cuộc thi): đọc tài nguyên, rồi
 * gọi `assertAccess(principal, rule)` của @ud-nexus/core.
 */
export async function requirePrincipal(
  prisma: PrismaClient,
  request: Request,
  now: Date,
  options: RequireSessionOptions = {},
): Promise<AuthorizedRequest> {
  const session = await requireSession(prisma, request, now, options);
  const grants = await findAccessGrants(prisma, session.user.id);
  return { session, principal: principalOf(session, grants) };
}

/**
 * Xác thực rồi kiểm `rule` (N14): 401 khi chưa đăng nhập, 403 FORBIDDEN khi thiếu quyền trên tài
 * nguyên được thấy, 404 NOT_FOUND khi tài nguyên ngoài phạm vi. Quy tắc chỉ theo vai trò hệ thống
 * không tra CSDL thêm.
 */
export async function requireAccess(
  prisma: PrismaClient,
  request: Request,
  now: Date,
  rule: AccessRule,
  options: RequireSessionOptions = {},
): Promise<AuthorizedRequest> {
  const authorized =
    rule.scope === "system"
      ? await requireSystemPrincipal(prisma, request, now, options)
      : await requirePrincipal(prisma, request, now, options);
  assertAccess(authorized.principal, rule);
  return authorized;
}

async function requireSystemPrincipal(
  prisma: PrismaClient,
  request: Request,
  now: Date,
  options: RequireSessionOptions,
): Promise<AuthorizedRequest> {
  const session = await requireSession(prisma, request, now, options);
  return { session, principal: principalOf(session, NO_SCOPED_GRANTS) };
}

function principalOf(session: ActiveSession, grants: AccessGrants): Principal {
  return { userId: session.user.id, systemRole: session.user.systemRole, grants };
}
