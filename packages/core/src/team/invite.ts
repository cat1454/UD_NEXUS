// Quy tắc thuần cho mã mời Crockford Base32 (XXX-XXX), đường dẫn mời 128 bit và hạn sử dụng (U05, T-021).
// Không dùng node:crypto trong @ud-nexus/core để gói an toàn khi import từ Client Component;
// nguồn ngẫu nhiên (crypto.randomInt / crypto.randomBytes) do tầng server truyền vào.
import { ConfigError } from "../env";

/** Bảng ký tự Crockford Base32 chuẩn 32 ký tự (bỏ I, L, O, U để tránh nhầm lẫn khi đọc/nhập). */
export const CROCKFORD_BASE32_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const TEAM_INVITE_CODE_LENGTH = 6;
export const TEAM_INVITE_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{6}$/;
export const TEAM_INVITE_TOKEN_BYTES = 16; // 128 bit
export const TEAM_INVITE_DEFAULT_TTL_DAYS = 7;
export const TEAM_INVITE_MIN_TTL_DAYS = 1;
export const TEAM_INVITE_MAX_TTL_DAYS = 365;
export const TEAM_INVITE_LINK_PATH = "/teams/join";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Sinh mã mời 6 ký tự thuộc bảng Crockford Base32 từ hàm sinh số nguyên ngẫu nhiên `[0, maxExclusive)`.
 * Ở tầng server phải truyền `(max) => crypto.randomInt(0, max)`.
 */
export function buildInviteCodeFromRandom(nextInt: (maxExclusive: number) => number): string {
  const alphabetLength = CROCKFORD_BASE32_ALPHABET.length;
  let code = "";
  for (let i = 0; i < TEAM_INVITE_CODE_LENGTH; i += 1) {
    const index = nextInt(alphabetLength);
    if (!Number.isInteger(index) || index < 0 || index >= alphabetLength) {
      throw new RangeError(
        `Chỉ số ký tự Crockford Base32 không hợp lệ: ${String(index)} (cần số nguyên 0..${alphabetLength - 1}).`,
      );
    }
    code += CROCKFORD_BASE32_ALPHABET[index];
  }
  return code;
}

/** Định dạng mã 6 ký tự Crockford Base32 sang dạng hiển thị `XXX-XXX` (API-21, API-22, API-23). */
export function formatInviteCode(rawCode: string): string {
  if (!TEAM_INVITE_CODE_PATTERN.test(rawCode)) {
    throw new Error(`Mã mời lưu trữ không đúng chuẩn 6 ký tự Crockford Base32: "${rawCode}".`);
  }
  return `${rawCode.slice(0, 3)}-${rawCode.slice(3, 6)}`;
}

/**
 * Chuẩn hóa chuỗi mã mời người dùng nhập: không phân biệt hoa thường, bỏ dấu cách/gạch ngang,
 * đổi `O → 0`, `I/L → 1`. Trả `null` nếu không khớp đúng 6 ký tự Crockford Base32 (dùng lại ở U06).
 */
export function normalizeInviteCode(input: string): string | null {
  const normalized = input
    .replace(/[\s-]+/g, "")
    .toUpperCase()
    .replaceAll("O", "0")
    .replaceAll("I", "1")
    .replaceAll("L", "1");
  return TEAM_INVITE_CODE_PATTERN.test(normalized) ? normalized : null;
}

/** Dựng đường dẫn mời đầy đủ từ `WEB_ORIGIN` và raw token 128 bit (chỉ trả một lần khi tạo/tạo lại). */
export function buildTeamInviteLink(webOrigin: string, rawToken: string): string {
  if (rawToken.trim() === "") {
    throw new Error("Raw token đường dẫn mời không được rỗng.");
  }
  const base = webOrigin.replace(/\/+$/, "");
  return `${base}${TEAM_INVITE_LINK_PATH}?token=${encodeURIComponent(rawToken)}`;
}

/** Tính mốc hết hạn mã mời tính từ `now` (UTC) theo số ngày TTL. */
export function computeInviteExpiresAt(now: Date, ttlDays: number): Date {
  if (
    !Number.isInteger(ttlDays) ||
    ttlDays < TEAM_INVITE_MIN_TTL_DAYS ||
    ttlDays > TEAM_INVITE_MAX_TTL_DAYS
  ) {
    throw new RangeError(
      `TTL mã mời phải là số nguyên từ ${TEAM_INVITE_MIN_TTL_DAYS} đến ${TEAM_INVITE_MAX_TTL_DAYS} ngày.`,
    );
  }
  return new Date(now.getTime() + ttlDays * DAY_MS);
}

/**
 * Đọc số ngày hiệu lực của mã mời và đường dẫn mời từ biến môi trường `TEAM_INVITE_TTL_DAYS`.
 * Mặc định 7 ngày theo bảng tham số vận hành; ném `ConfigError` nếu cấu hình sai định dạng.
 */
export function readTeamInviteTtlDays(
  env: Readonly<Record<string, string | undefined>>,
  name = "TEAM_INVITE_TTL_DAYS",
): number {
  const raw = env[name]?.trim();
  if (raw === undefined || raw === "") return TEAM_INVITE_DEFAULT_TTL_DAYS;

  const days = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;
  if (
    !Number.isInteger(days) ||
    days < TEAM_INVITE_MIN_TTL_DAYS ||
    days > TEAM_INVITE_MAX_TTL_DAYS
  ) {
    throw new ConfigError(
      `${name}="${raw}" không phải số ngày hiệu lực mã mời hợp lệ.`,
      `Đặt ${name} là số nguyên từ ${TEAM_INVITE_MIN_TTL_DAYS} đến ${TEAM_INVITE_MAX_TTL_DAYS} hoặc bỏ trống để dùng mặc định ${TEAM_INVITE_DEFAULT_TTL_DAYS} ngày.`,
    );
  }
  return days;
}
