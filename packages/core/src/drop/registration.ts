// Quy tắc đăng ký Phiên ghép đội (N01, QT4, T-067): khi nào còn nhận đăng ký và sửa, khi nào xác nhận
// tham gia được ghi. Worker (T-068) chuyển SCHEDULED → COLLECTING lúc bắt đầu và đóng sau 2 phút.
import { isAnonRestricted } from "./room";

/** Cửa sổ COLLECTING: 2 phút đầu của phiên, cũng là lúc duy nhất xác nhận tham gia được ghi. */
export const DROP_COLLECTING_MS = 2 * 60_000;
export const DROP_TRIAL_MATCHING_MS = 30_000;
export const DROP_DISCUSSION_MS = 8 * 60_000;
export const DROP_CHOICE_MS = 90_000;
export const DROP_TRIAL_DURATION_MS =
  DROP_COLLECTING_MS + DROP_TRIAL_MATCHING_MS + DROP_DISCUSSION_MS + DROP_CHOICE_MS;

/** Trạng thái phiên còn nhận đăng ký; Worker có thể chậm vài giây mới chuyển sang COLLECTING. */
const OPEN_SESSION_STATUSES: ReadonlySet<string> = new Set(["SCHEDULED", "COLLECTING"]);

/**
 * - `DRAFT`: trước giờ bắt đầu, lưu và sửa được nhưng chưa xác nhận được.
 * - `COLLECTING`: 2 phút đầu, lưu, sửa và xác nhận được.
 * - `CLOSED`: từ phút thứ 2 hoặc phiên đã sang trạng thái khác, mọi thay đổi trả DROP_REGISTRATION_CLOSED.
 */
export type DropRegistrationWindow = "DRAFT" | "COLLECTING" | "CLOSED";

export interface DropSessionTiming {
  readonly status: string;
  readonly startsAt: Date;
}

export interface DropAccountStatus {
  readonly accountStatus: string;
  readonly anonRestrictedUntil: Date | null;
}

/**
 * Tài khoản được tham gia Phiên ghép đội tại `now` (QT1, QT11): ACTIVE, hoặc ANON_RESTRICTED đã qua
 * `anon_restricted_until` (chưa có job đưa trạng thái về ACTIVE; cùng mốc với {@link isAnonRestricted}).
 * ANON_RESTRICTED không ghi hạn là chưa được gỡ; trạng thái khác (SUSPENDED) không được tham gia.
 * API-46/API-47, WS-04 và Worker ghép phòng (T-068) cùng dùng để bản đã xác nhận không bị loại sau đó.
 */
export function isDropAccountActive(account: DropAccountStatus, now: Date): boolean {
  if (account.accountStatus === "ACTIVE") return true;
  return account.accountStatus === "ANON_RESTRICTED" && !isAnonRestricted(account, now);
}

/** Mã lỗi trả cho tài khoản không được tham gia Phiên ghép đội. */
export type DropAccountBlock = "ANON_RESTRICTED" | "ACCOUNT_SUSPENDED";

/**
 * `null` khi tài khoản được tham gia ({@link isDropAccountActive}); ngược lại là mã lỗi, để Web
 * (API-46/API-47) và Realtime (WS-04) trả cùng mã cho cùng trạng thái.
 */
export function dropAccountBlock(account: DropAccountStatus, now: Date): DropAccountBlock | null {
  if (isDropAccountActive(account, now)) return null;
  return account.accountStatus === "ANON_RESTRICTED" ? "ANON_RESTRICTED" : "ACCOUNT_SUSPENDED";
}

export function dropRegistrationWindow(
  session: DropSessionTiming,
  now: Date,
): DropRegistrationWindow {
  if (!OPEN_SESSION_STATUSES.has(session.status)) return "CLOSED";
  const startsAt = session.startsAt.getTime();
  const current = now.getTime();
  if (current < startsAt) return "DRAFT";
  return current < startsAt + DROP_COLLECTING_MS ? "COLLECTING" : "CLOSED";
}

export interface ConfirmationInput {
  readonly confirm: boolean;
  readonly filterStatus: "ACCEPTED" | "REJECTED";
  readonly window: DropRegistrationWindow;
  /** confirmed_at đang lưu; `null` khi tạo mới. */
  readonly previous: Date | null;
  readonly now: Date;
}

/**
 * confirmed_at sau khi lưu (API-46, API-47): ghi `now` khi xác nhận trong COLLECTING và nhận định
 * ACCEPTED; về `null` khi bản sửa bị REJECTED; còn lại giữ nguyên. Không tự quyết lỗi: nơi gọi trả
 * 422 STATEMENT_REJECTED khi `confirm = true` mà nhận định vẫn REJECTED.
 */
export function resolveConfirmedAt(input: ConfirmationInput): Date | null {
  if (input.filterStatus === "REJECTED") return null;
  if (input.confirm && input.window === "COLLECTING") return input.previous ?? input.now;
  return input.previous;
}
