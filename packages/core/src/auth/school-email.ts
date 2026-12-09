// Quy tắc thuần cho xác minh email trường bằng OTP 6 số và khai báo MSSV dự phòng (QT1, ADR-15).
import { createHash, randomInt, timingSafeEqual } from "node:crypto";

export const SCHOOL_EMAIL_OTP_TTL_SECONDS = 600;
export const SCHOOL_EMAIL_OTP_RESEND_SECONDS = 60;
export const SCHOOL_EMAIL_OTP_HOUR_WINDOW_SECONDS = 3600;
export const SCHOOL_EMAIL_OTP_MAX_PER_HOUR = 5;
export const SCHOOL_EMAIL_OTP_MAX_ATTEMPTS = 5;
export const STUDENT_CODE_MAX_LENGTH = 20;

export function normalizeSchoolEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function schoolEmailOtpKey(userId: string): string {
  return `verify_email:${userId}`;
}

export function schoolEmailCooldownKey(userId: string): string {
  return `verify_email_cooldown:${userId}`;
}

export function schoolEmailHourlyKey(userId: string): string {
  return `verify_email_hourly:${userId}`;
}

/** Sinh mã OTP 6 chữ số ngẫu nhiên an toàn về mặt mật mã. */
export function generateSchoolEmailOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

/** Băm SHA-256 gắn với tài khoản và email trường để không dùng chéo mã giữa hai yêu cầu. */
export function hashSchoolEmailOtp(userId: string, schoolEmail: string, code: string): string {
  return createHash("sha256")
    .update(`${userId}:${normalizeSchoolEmail(schoolEmail)}:${code}`, "utf8")
    .digest("hex");
}

/** So sánh hai mã băm SHA-256 dạng hex với thời gian không phụ thuộc vị trí sai khác. */
export function verifySchoolEmailOtpHash(expectedHex: string, candidateHex: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(expectedHex) || !/^[0-9a-f]{64}$/i.test(candidateHex)) {
    return false;
  }
  const expected = Buffer.from(expectedHex.toLowerCase(), "hex");
  const candidate = Buffer.from(candidateHex.toLowerCase(), "hex");
  return expected.length === candidate.length && timingSafeEqual(expected, candidate);
}
