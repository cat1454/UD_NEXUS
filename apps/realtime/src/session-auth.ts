// Xác thực kết nối Socket.IO bằng cookie phiên `ud_session` do Web cấp (D01, T-015). Realtime chỉ đọc
// `auth_sessions`, không gia hạn hay thu hồi phiên: các việc đó thuộc API của Web.
import { createHash } from "node:crypto";

import { sessionState } from "@ud-nexus/core";

/** Tên cookie phiên; trùng `SESSION_COOKIE` của apps/web/lib/auth/session.ts. */
export const SESSION_COOKIE = "ud_session";

/** Mã lỗi trả cho client qua sự kiện `connect_error` (`err.message`). */
export const HANDSHAKE_ERROR = {
  unauthenticated: "UNAUTHENTICATED",
  unavailable: "SERVICE_UNAVAILABLE",
  /** Tài khoản đã mở đủ số kết nối cho phép; Web dùng cùng mã trong components/drop/connection-banner.tsx. */
  tooManyConnections: "TOO_MANY_CONNECTIONS",
} as const;

/** Các cột của `auth_sessions` và `users` cần để quyết định cho kết nối hay không. */
export interface HandshakeSessionRecord {
  readonly id: string;
  readonly userId: string;
  readonly expiresAt: Date;
  readonly absoluteExpiresAt: Date;
  readonly revokedAt: Date | null;
  readonly user: {
    readonly systemRole: string;
    readonly accountStatus: string;
    readonly anonymizedAt: Date | null;
  };
}

/** Tra phiên theo hash token; `null` khi không có. */
export type FindSessionByTokenHash = (tokenHash: string) => Promise<HandshakeSessionRecord | null>;

/** Danh tính gắn vào `socket.data` sau khi bắt tay thành công. */
export interface SocketIdentity {
  readonly sessionId: string;
  readonly userId: string;
  readonly systemRole: string;
}

/**
 * SHA-256 dạng hex của token phiên; CSDL chỉ lưu giá trị này. Cách băm phải giống `hashToken` của
 * apps/web/lib/auth/session.ts, test tích hợp kiểm lại bằng phiên ghi theo đúng định dạng đó.
 */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Lấy giá trị cookie `name` từ header Cookie thô; `undefined` khi không có hoặc rỗng. */
export function readCookieValue(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  for (const pair of header.split(";")) {
    const separator = pair.indexOf("=");
    if (separator < 0 || pair.slice(0, separator).trim() !== name) continue;
    const value = pair.slice(separator + 1).trim();
    return value === "" ? undefined : value;
  }
  return undefined;
}

/**
 * Chặn Cross-Site WebSocket Hijacking: CORS chỉ áp cho XHR, còn bắt tay WebSocket thì trình duyệt
 * gửi cookie bất kể trang gọi là trang nào. Trình duyệt luôn gửi Origin khi gọi khác origin; thiếu
 * Origin chỉ xảy ra khi Web và Realtime cùng origin (sau reverse proxy) hoặc client không phải trình
 * duyệt, mà client đó vẫn phải có cookie phiên hợp lệ.
 */
export function isOriginAllowed(origin: string | undefined, allowedOrigin: string): boolean {
  return origin === undefined || origin === allowedOrigin;
}

/** Tra nhiều phiên theo id (kiểm lại các socket đang mở); phiên không còn thì không có trong kết quả. */
export type FindSessionsByIds = (
  sessionIds: readonly string[],
) => Promise<readonly HandshakeSessionRecord[]>;

/**
 * Danh tính của phiên nếu phiên còn dùng được cho Realtime, ngược lại `null`: đã thu hồi hoặc hết hạn,
 * tài khoản đã ẩn danh hóa hoặc đang bị khóa (tài khoản bị khóa chỉ được khiếu nại qua API, QT1).
 */
export function identityOf(session: HandshakeSessionRecord, now: Date): SocketIdentity | null {
  if (sessionState(session, now) !== "ACTIVE") return null;
  if (session.user.anonymizedAt !== null || session.user.accountStatus === "SUSPENDED") return null;
  return { sessionId: session.id, userId: session.userId, systemRole: session.user.systemRole };
}

/**
 * Danh tính của phiên trong cookie, hoặc `null` khi phải từ chối: thiếu cookie, phiên không tồn tại,
 * hoặc {@link identityOf} trả `null`. Lỗi CSDL được ném ra để nơi gọi trả SERVICE_UNAVAILABLE.
 */
export async function authenticateHandshake(
  cookieHeader: string | undefined,
  now: Date,
  findSession: FindSessionByTokenHash,
): Promise<SocketIdentity | null> {
  const token = readCookieValue(cookieHeader, SESSION_COOKIE);
  if (token === undefined) return null;
  const session = await findSession(hashSessionToken(token));
  return session === null ? null : identityOf(session, now);
}
