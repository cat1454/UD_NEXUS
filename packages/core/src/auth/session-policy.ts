// Chính sách thời hạn phiên đăng nhập phía máy chủ (D01, U01, QT1). Hàm thuần để Web và Realtime
// (bắt tay Socket.IO, T-030) dùng chung một cách tính.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Admin, BTC/Giám khảo/Cố vấn (STAFF): hết phiên sau 30 phút không hoạt động, tối đa 12 giờ (D01). */
export const SENSITIVE_IDLE_MINUTES = 30;
const SENSITIVE_ABSOLUTE_MS = 12 * HOUR_MS;

/** Sinh viên: gia hạn trượt 7 ngày (D01). */
const STANDARD_SLIDING_MS = 7 * DAY_MS;
/** Trần tuyệt đối của phiên sinh viên (ADR-24): hết 30 ngày phải đăng nhập lại dù vẫn hoạt động. */
const STANDARD_ABSOLUTE_MS = 30 * DAY_MS;

/**
 * Khoảng tối thiểu giữa hai lần ghi gia hạn vào CSDL. Mỗi request đều là "hoạt động", nhưng ghi
 * `auth_sessions` ở mọi request là thừa; sai số 60 giây không đáng kể so với hạn 30 phút.
 */
export const SESSION_TOUCH_INTERVAL_MS = MINUTE_MS;

const SENSITIVE_SYSTEM_ROLES = new Set(["ADMIN", "STAFF"]);

export type SessionScope = "FULL" | "SUSPENDED_APPEAL_ONLY";
export type SessionStateName = "ACTIVE" | "EXPIRED" | "REVOKED";

export interface SessionTimes {
  readonly idleTimeoutMinutes: number | null;
  readonly expiresAt: Date;
  readonly absoluteExpiresAt: Date;
}

export interface SessionTimesSnapshot {
  readonly expiresAt: Date;
  readonly absoluteExpiresAt: Date;
  readonly revokedAt: Date | null;
}

export interface RenewableSession {
  readonly idleTimeoutMinutes: number | null;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
  readonly absoluteExpiresAt: Date;
}

export interface SessionRenewal {
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
}

/**
 * Vai trò quyết định mức phiên (D01). BTC là vai trò theo phạm vi (`organizer_members`, `competition_organizers`),
 * không nằm ở `system_role`, nên chủ nhiệm CLB là sinh viên vẫn phải nhận mức của BTC.
 * Giám khảo, Cố vấn theo phạm vi do T-029 thêm vào khi có bảng.
 */
export interface SessionRole {
  readonly systemRole: string;
  readonly hasOrganizerRole: boolean;
}

/** Phiên vừa được siết về mức nhạy cảm, kèm mốc hoạt động để ghi cùng lúc. */
export interface SessionTightening extends SessionTimes {
  readonly lastSeenAt: Date;
}

/** Admin, STAFF hoặc thành viên BTC của ít nhất một đơn vị hoặc cuộc thi: 30 phút không hoạt động, tối đa 12 giờ. */
export function isSensitiveSessionRole(role: SessionRole): boolean {
  return SENSITIVE_SYSTEM_ROLES.has(role.systemRole) || role.hasOrganizerRole;
}

/** Cửa sổ gia hạn: hạn nhàn rỗi của vai trò nhạy cảm, hoặc 7 ngày trượt của sinh viên. */
function slidingWindowMs(idleTimeoutMinutes: number | null): number {
  return idleTimeoutMinutes === null ? STANDARD_SLIDING_MS : idleTimeoutMinutes * MINUTE_MS;
}

/** Thời hạn của phiên mới theo vai trò. Vai trò hệ thống lạ, không có vai trò BTC dùng mức sinh viên. */
export function initialSessionTimes(role: SessionRole, now: Date): SessionTimes {
  const at = (ms: number) => new Date(now.getTime() + ms);
  if (isSensitiveSessionRole(role)) {
    return {
      idleTimeoutMinutes: SENSITIVE_IDLE_MINUTES,
      expiresAt: at(slidingWindowMs(SENSITIVE_IDLE_MINUTES)),
      absoluteExpiresAt: at(SENSITIVE_ABSOLUTE_MS),
    };
  }
  return {
    idleTimeoutMinutes: null,
    expiresAt: at(STANDARD_SLIDING_MS),
    absoluteExpiresAt: at(STANDARD_ABSOLUTE_MS),
  };
}

/** Trạng thái phiên tại `now`. Đúng mốc hết hạn là đã hết hạn. */
export function sessionState(session: SessionTimesSnapshot, now: Date): SessionStateName {
  if (session.revokedAt !== null) return "REVOKED";
  const t = now.getTime();
  if (session.expiresAt.getTime() <= t || session.absoluteExpiresAt.getTime() <= t) {
    return "EXPIRED";
  }
  return "ACTIVE";
}

/**
 * Hạn mới khi người dùng hoạt động lúc `now` (phiên đã được kiểm còn hiệu lực). Trả `null` khi vừa
 * gia hạn chưa quá {@link SESSION_TOUCH_INTERVAL_MS}. Không vượt trần tuyệt đối và không rút ngắn hạn
 * hiện có (phiên tạo theo chính sách cũ giữ nguyên hạn đã cấp).
 */
export function renewSessionExpiry(session: RenewableSession, now: Date): SessionRenewal | null {
  if (now.getTime() - session.lastSeenAt.getTime() < SESSION_TOUCH_INTERVAL_MS) return null;
  const sliding = now.getTime() + slidingWindowMs(session.idleTimeoutMinutes);
  const capped = Math.min(sliding, session.absoluteExpiresAt.getTime());
  const expiresAt = new Date(Math.max(capped, session.expiresAt.getTime()));
  return { expiresAt, lastSeenAt: now };
}

/**
 * Siết phiên mức sinh viên về mức nhạy cảm khi người dùng vừa được cấp vai trò BTC, STAFF hoặc ADMIN
 * trong lúc phiên còn mở (D01). Hạn nhàn rỗi tính lại từ `now`; trần tuyệt đối là mốc sớm hơn giữa trần
 * hiện có và `now` + 12 giờ. Trả `null` khi phiên đã ở mức nhạy cảm. Không có chiều ngược lại: bị gỡ vai
 * trò thì phiên vẫn giữ mức chặt tới khi đăng nhập lại.
 */
export function tightenSessionForSensitiveRole(
  session: RenewableSession,
  now: Date,
): SessionTightening | null {
  if (session.idleTimeoutMinutes !== null) return null;
  const t = now.getTime();
  const absoluteExpiresAt = new Date(
    Math.min(session.absoluteExpiresAt.getTime(), t + SENSITIVE_ABSOLUTE_MS),
  );
  const expiresAt = new Date(
    Math.min(t + slidingWindowMs(SENSITIVE_IDLE_MINUTES), absoluteExpiresAt.getTime()),
  );
  return {
    idleTimeoutMinutes: SENSITIVE_IDLE_MINUTES,
    expiresAt,
    absoluteExpiresAt,
    lastSeenAt: now,
  };
}

/** Phạm vi phiên theo trạng thái tài khoản (QT1): tài khoản bị khóa chỉ được khiếu nại. */
export function sessionScopeOf(accountStatus: string): SessionScope {
  return accountStatus === "SUSPENDED" ? "SUSPENDED_APPEAL_ONLY" : "FULL";
}
