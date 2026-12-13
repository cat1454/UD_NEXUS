// Xác thực người gọi cho API cần đăng nhập. T-029 mở rộng thành hàm bảo vệ phân quyền đầy đủ
// (vai trò, phạm vi đơn vị/cuộc thi).
import { ApiError } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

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
const ADMIN_ROLE = "ADMIN";

export interface RequireSessionOptions {
  /**
   * Cho phép phiên hạn chế SUSPENDED_APPEAL_ONLY (QT1). Chỉ API-04, API-05, API-71, API-72 bật cờ này;
   * mọi route khác để mặc định nên tài khoản bị khóa nhận 403 ACCOUNT_SUSPENDED.
   */
  readonly allowSuspended?: boolean;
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
 * Đọc phiên đăng nhập tùy chọn cho endpoint công khai (ví dụ API-45).
 * Trả `null` khi thiếu cookie, phiên không hợp lệ/hết hạn, tài khoản đã ẩn danh hóa hoặc bị khóa.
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
  if (
    found === null ||
    found.user.anonymizedAt !== null ||
    found.user.accountStatus === "SUSPENDED"
  ) {
    return null;
  }
  return touchSession(prisma, found, now);
}

/** Yêu cầu phiên đăng nhập hợp lệ có `system_role = ADMIN`; vai trò khác nhận 403 FORBIDDEN. */
export async function requireAdminSession(
  prisma: PrismaClient,
  request: Request,
  now: Date,
): Promise<ActiveSession> {
  const session = await requireSession(prisma, request, now);
  if (session.user.systemRole !== ADMIN_ROLE) {
    throw new ApiError("FORBIDDEN");
  }
  return session;
}
