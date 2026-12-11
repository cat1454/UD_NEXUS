// Quy tắc thuần cho xác minh email trường bằng OTP 6 số và khai báo MSSV dự phòng (QT1, D18, ADR-15).
// Không dùng node:crypto trong @ud-nexus/core để gói an toàn khi import từ Client Component.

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

export function schoolEmailTargetCooldownKey(emailHash: string): string {
  return `verify_email_cooldown:email:${emailHash}`;
}

export function schoolEmailTargetHourlyKey(emailHash: string): string {
  return `verify_email_hourly:email:${emailHash}`;
}
