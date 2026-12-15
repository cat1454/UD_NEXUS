// Quy tắc thuần cho giới hạn tần suất nhập mã mời sai trên Redis (API-24, U06, T-022).
// Không import node:* để @ud-nexus/core an toàn khi dùng từ Client Component.

/** Ngưỡng Tab 2 ("Giới hạn tần suất") & API-24: 10 lần nhập sai/giờ/tài khoản, 30/giờ/IP. */
export const TEAM_INVITE_RATE_LIMIT_WINDOW_SECONDS = 3600;
export const TEAM_INVITE_MAX_FAILED_PER_USER_PER_HOUR = 10;
export const TEAM_INVITE_MAX_FAILED_PER_IP_PER_HOUR = 30;

const RATE_LIMIT_PREFIX = "rate_limit:team_invite";

/** Khóa Redis đếm số lần nhập mã mời sai theo tài khoản. */
export function teamInviteUserRateLimitKey(userId: string): string {
  return `${RATE_LIMIT_PREFIX}:user:${userId}`;
}

/** Khóa Redis đếm số lần nhập mã mời sai theo địa chỉ IP. */
export function teamInviteIpRateLimitKey(ip: string): string {
  return `${RATE_LIMIT_PREFIX}:ip:${ip}`;
}
