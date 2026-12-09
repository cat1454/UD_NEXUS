// Phiên đăng nhập phía máy chủ (D01, U01). T-013 tạo phiên khi đăng nhập và tra phiên cho API cần
// đăng nhập; gia hạn trượt, đăng xuất, thu hồi và GET /auth/session thuộc T-015.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { PrismaClient } from "@ud-nexus/db";

export const SESSION_COOKIE = "ud_session";
export const CSRF_HEADER = "x-csrf-token";

const TOKEN_BYTES = 32;
const CSRF_CONTEXT = "ud-nexus:csrf:v1";
const USER_AGENT_MAX_LENGTH = 255;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Vai trò nhạy cảm: hết phiên sau 30 phút không hoạt động, tối đa 12 giờ (D01). */
const SENSITIVE_IDLE_MINUTES = 30;
const SENSITIVE_ABSOLUTE_MS = 12 * HOUR_MS;
/** Sinh viên: gia hạn trượt 7 ngày (D01). */
const STANDARD_SLIDING_MS = 7 * DAY_MS;
/**
 * Trần tuyệt đối cho phiên sinh viên. D01 chưa nêu; tạm đặt 30 ngày để phiên trượt không kéo dài vô hạn.
 * T-015 chốt lại khi làm gia hạn trượt.
 */
const STANDARD_ABSOLUTE_MS = 30 * DAY_MS;

export interface SessionTimes {
  readonly idleTimeoutMinutes: number | null;
  readonly expiresAt: Date;
  readonly absoluteExpiresAt: Date;
}

/**
 * Thời hạn phiên theo vai trò hệ thống. STAFF gồm BTC, Giám khảo và Cố vấn; vai trò theo phạm vi chưa
 * có ở T-013 nên STAFF dùng mức nghiêm của BTC/Giám khảo.
 */
export function sessionTimesFor(systemRole: string, now: Date): SessionTimes {
  const at = (ms: number) => new Date(now.getTime() + ms);
  if (systemRole === "ADMIN" || systemRole === "STAFF") {
    return {
      idleTimeoutMinutes: SENSITIVE_IDLE_MINUTES,
      expiresAt: at(SENSITIVE_IDLE_MINUTES * MINUTE_MS),
      absoluteExpiresAt: at(SENSITIVE_ABSOLUTE_MS),
    };
  }
  return {
    idleTimeoutMinutes: null,
    expiresAt: at(STANDARD_SLIDING_MS),
    absoluteExpiresAt: at(STANDARD_ABSOLUTE_MS),
  };
}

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

export async function createSession(
  prisma: PrismaClient,
  input: CreateSessionInput,
): Promise<NewSession> {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  const times = sessionTimesFor(input.systemRole, input.now);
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
  if (session === null || session.revokedAt !== null) return null;
  if (session.expiresAt <= now || session.absoluteExpiresAt <= now) return null;
  return session;
}

export type ActiveSession = NonNullable<Awaited<ReturnType<typeof findActiveSession>>>;
