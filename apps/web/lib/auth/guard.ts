// Xác thực người gọi cho API cần đăng nhập. T-029 mở rộng thành hàm bảo vệ phân quyền đầy đủ
// (vai trò, phạm vi, phiên hạn chế SUSPENDED_APPEAL_ONLY).
import { ApiError } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import { readCookie } from "./cookies";
import {
  CSRF_HEADER,
  SESSION_COOKIE,
  findActiveSession,
  isCsrfTokenValid,
  type ActiveSession,
} from "./session";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const ADMIN_ROLE = "ADMIN";

/**
 * Trả phiên hợp lệ của người gọi.
 * - Thiếu cookie, phiên thu hồi/hết hạn, tài khoản đã ẩn danh hóa: 401 UNAUTHENTICATED.
 * - Request thay đổi dữ liệu thiếu hoặc sai X-CSRF-Token: 403 CSRF_INVALID.
 * - Tài khoản SUSPENDED: 403 ACCOUNT_SUSPENDED (API khiếu nại sẽ được mở riêng ở T-029).
 */
export async function requireSession(
  prisma: PrismaClient,
  request: Request,
  now: Date,
): Promise<ActiveSession> {
  const token = readCookie(request, SESSION_COOKIE);
  const session =
    token === undefined || token === "" ? null : await findActiveSession(prisma, token, now);
  if (session === null || session.user.anonymizedAt !== null) throw new ApiError("UNAUTHENTICATED");

  if (
    !SAFE_METHODS.has(request.method.toUpperCase()) &&
    !isCsrfTokenValid(request.headers.get(CSRF_HEADER), session.csrfSecretHash)
  ) {
    throw new ApiError("CSRF_INVALID");
  }
  if (session.user.accountStatus === "SUSPENDED") throw new ApiError("ACCOUNT_SUSPENDED");
  return session;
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
