// Xác thực và phân quyền người gọi cho Route Handler. Quyết định phân quyền nằm ở `decideAccess` của
// @ud-nexus/core (N14, T-029), quyền theo phạm vi đọc bằng `findAccessGrants` của @ud-nexus/db; cả hai
// dùng chung với Realtime.
import {
  ApiError,
  NO_SCOPED_GRANTS,
  assertAccess,
  type AccessGrants,
  type AccessRule,
  type Principal,
} from "@ud-nexus/core";
import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";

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

export interface RequireSessionOptions {
  /**
   * Cho phép phiên hạn chế SUSPENDED_APPEAL_ONLY (QT1). Chỉ API-04, API-05, API-71, API-72 bật cờ này;
   * mọi route khác để mặc định nên tài khoản bị khóa nhận 403 ACCOUNT_SUSPENDED.
   */
  readonly allowSuspended?: boolean;
  /** QT13 yêu cầu tài khoản ACTIVE trước khi kiểm CSRF. */
  readonly requireActive?: boolean;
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

  if (options.requireActive && found.user.accountStatus !== "ACTIVE") {
    throw new ApiError(
      found.user.accountStatus === "SUSPENDED" ? "ACCOUNT_SUSPENDED" : "FORBIDDEN",
    );
  }
  if (
    !SAFE_METHODS.has(request.method.toUpperCase()) &&
    !isCsrfTokenValid(request.headers.get(CSRF_HEADER), found.csrfSecretHash)
  ) {
    throw new ApiError("CSRF_INVALID");
  }
  if (found.user.accountStatus === "SUSPENDED" && options.allowSuspended !== true) {
    throw new ApiError("ACCOUNT_SUSPENDED");
  }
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
