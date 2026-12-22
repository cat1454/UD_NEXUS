// Phiên đăng nhập phía máy chủ (D01, U01, QT1). T-013 tạo phiên khi đăng nhập; T-015 thêm gia hạn
// trượt, đăng xuất và thu hồi mọi phiên khi khóa tài khoản. Chính sách thời hạn nằm ở @ud-nexus/core.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import {
  initialSessionTimes,
  isSensitiveSessionRole,
  renewSessionExpiry,
  sessionState,
  tightenSessionForSensitiveRole,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

export const SESSION_COOKIE = "ud_session";
export const CSRF_HEADER = "x-csrf-token";

const TOKEN_BYTES = 32;
const CSRF_CONTEXT = "ud-nexus:csrf:v1";
const USER_AGENT_MAX_LENGTH = 255;

/** Lý do thu hồi phiên (CHECK auth_sessions_revoked_reason_check). */
export type SessionRevokeReason = "LOGOUT" | "ACCOUNT_LOCKED" | "EXPIRED" | "ADMIN";

/** Client Prisma hoặc transaction đang mở: thu hồi phiên chạy được trong transaction của nơi gọi. */
type Db = PrismaClient | Prisma.TransactionClient;

/** SHA-256 dạng hex (64 ký tự) của token; CSDL chỉ lưu giá trị này. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Mã CSRF suy ra từ token phiên, nên GET /auth/session (T-015) trả lại được bất kỳ lúc nào mà CSDL chỉ
 * giữ hash. Không đoán được nếu không có cookie phiên (HttpOnly).
 */
export function deriveCsrfToken(sessionToken: string): string {
  return createHmac("sha256", sessionToken).update(CSRF_CONTEXT).digest("base64url");
}

/** So khớp mã CSRF trong header với hash đã lưu, thời gian so sánh không phụ thuộc nội dung. */
export function isCsrfTokenValid(provided: string | null, csrfSecretHash: string): boolean {
  if (provided === null || provided === "") return false;
  const expected = Buffer.from(csrfSecretHash, "hex");
  const actual = Buffer.from(hashToken(provided), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export interface NewSession {
  /** Giá trị cookie ud_session; chỉ trả về một lần, không lưu. */
  readonly token: string;
  readonly expiresAt: Date;
  /** Trần tuyệt đối; cookie sống tới mốc này, còn hạn trượt/nhàn rỗi do máy chủ kiểm ở mỗi request. */
  readonly absoluteExpiresAt: Date;
}

export interface CreateSessionInput {
  readonly userId: string;
  readonly systemRole: string;
  readonly userAgent: string | null;
  readonly now: Date;
}

/** Người dùng đang là thành viên BTC (chưa thu hồi) của ít nhất một đơn vị hoặc một cuộc thi. */
async function hasActiveOrganizerRole(prisma: PrismaClient, userId: string): Promise<boolean> {
  const membership = await prisma.organizerMember.findFirst({
    where: { userId, revokedAt: null },
    select: { userId: true },
  });
  if (membership !== null) return true;
  const competitionRole = await prisma.competitionOrganizer.findFirst({
    where: { userId, revokedAt: null },
    select: { userId: true },
  });
  return competitionRole !== null;
}

/** Tạo phiên mới; thời hạn theo vai trò hệ thống và vai trò BTC theo đơn vị, cuộc thi (D01). */
export async function createSession(
  prisma: PrismaClient,
  input: CreateSessionInput,
): Promise<NewSession> {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const hasOrganizerRole = await hasActiveOrganizerRole(prisma, input.userId);
  const times = initialSessionTimes({ systemRole: input.systemRole, hasOrganizerRole }, input.now);
  await prisma.authSession.create({
    data: {
      userId: input.userId,
      tokenHash: hashToken(token),
      csrfSecretHash: hashToken(deriveCsrfToken(token)),
      idleTimeoutMinutes: times.idleTimeoutMinutes,
      lastSeenAt: input.now,
      expiresAt: times.expiresAt,
      absoluteExpiresAt: times.absoluteExpiresAt,
      userAgent: input.userAgent?.slice(0, USER_AGENT_MAX_LENGTH) ?? null,
    },
  });
  return { token, expiresAt: times.expiresAt, absoluteExpiresAt: times.absoluteExpiresAt };
}

/** Phiên còn hiệu lực kèm người dùng; `null` nếu không có, đã thu hồi hoặc đã hết hạn. */
export async function findActiveSession(prisma: PrismaClient, token: string, now: Date) {
  const session = await prisma.authSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (session === null || sessionState(session, now) !== "ACTIVE") return null;
  return session;
}

export type ActiveSession = NonNullable<Awaited<ReturnType<typeof findActiveSession>>>;

/**
 * Thời hạn cần ghi khi người dùng hoạt động lúc `now`; `null` nếu chưa cần ghi. Phiên mức sinh viên mà
 * người dùng nay đã là Admin, STAFF hoặc BTC thì siết về mức nhạy cảm thay vì gia hạn (D01). Chỉ tra
 * bảng vai trò BTC khi sắp ghi, tức tối đa mỗi 60 giây một lần cho mỗi phiên mức sinh viên.
 */
async function nextSessionTimes(prisma: PrismaClient, session: ActiveSession, now: Date) {
  const renewal = renewSessionExpiry(session, now);
  if (renewal === null || session.idleTimeoutMinutes !== null) return renewal;
  const hasOrganizerRole = await hasActiveOrganizerRole(prisma, session.userId);
  if (!isSensitiveSessionRole({ systemRole: session.user.systemRole, hasOrganizerRole })) {
    return renewal;
  }
  return tightenSessionForSensitiveRole(session, now) ?? renewal;
}

/**
 * Gia hạn trượt khi người dùng hoạt động (D01). Chỉ ghi CSDL khi lần gia hạn trước đã quá 60 giây.
 * Lệnh ghi chỉ áp khi phiên chưa thu hồi và `last_seen_at` đang lưu cũ hơn lần này, nên request đọc
 * trước mà ghi sau không kéo lùi hạn do request mới hơn đã gia hạn. Không ghi được thì đọc lại: phiên
 * vừa bị thu hồi (đăng xuất, khóa tài khoản) trả `null` để request này cũng bị từ chối; phiên đã được
 * gia hạn xa hơn thì dùng hạn đang lưu. Trong 60 giây không ghi, phiên bị thu hồi giữa lúc đọc và lúc
 * xử lý chỉ còn lọt request đang chạy.
 */
export async function touchSession(
  prisma: PrismaClient,
  session: ActiveSession,
  now: Date,
): Promise<ActiveSession | null> {
  const renewal = await nextSessionTimes(prisma, session, now);
  if (renewal === null) return session;
  const { count } = await prisma.authSession.updateMany({
    where: { id: session.id, revokedAt: null, lastSeenAt: { lt: renewal.lastSeenAt } },
    data: renewal,
  });
  if (count > 0) return { ...session, ...renewal };

  const current = await prisma.authSession.findUnique({
    where: { id: session.id },
    select: {
      revokedAt: true,
      expiresAt: true,
      lastSeenAt: true,
      idleTimeoutMinutes: true,
      absoluteExpiresAt: true,
    },
  });
  if (current === null || current.revokedAt !== null) return null;
  return { ...session, ...current };
}

/** Thu hồi một phiên (đăng xuất). Phiên đã thu hồi trước đó giữ nguyên lý do cũ. */
export async function revokeSession(
  db: Db,
  sessionId: string,
  reason: SessionRevokeReason,
  now: Date,
): Promise<void> {
  await db.authSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: now, revokedReason: reason },
  });
}

/** Thu hồi mọi phiên đang mở của người dùng; trả số phiên đã thu hồi. */
export async function revokeAllUserSessions(
  db: Db,
  userId: string,
  reason: SessionRevokeReason,
  now: Date,
): Promise<number> {
  const result = await db.authSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now, revokedReason: reason },
  });
  return result.count;
}
