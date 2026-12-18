// Lưu, giới hạn tốc độ và xác minh nguyên tử mã OTP 6 số email trường trên Redis (D18, ADR-15).
// Chứa các hàm dùng node:crypto ở tầng server để không kéo node:crypto vào gói @ud-nexus/core.
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";

import {
  SCHOOL_EMAIL_OTP_HOUR_WINDOW_SECONDS,
  SCHOOL_EMAIL_OTP_MAX_ATTEMPTS,
  SCHOOL_EMAIL_OTP_MAX_PER_HOUR,
  SCHOOL_EMAIL_OTP_RESEND_SECONDS,
  SCHOOL_EMAIL_OTP_TTL_SECONDS,
  normalizeSchoolEmail,
  schoolEmailCooldownKey,
  schoolEmailHourlyKey,
  schoolEmailOtpKey,
  schoolEmailTargetCooldownKey,
  schoolEmailTargetHourlyKey,
} from "@ud-nexus/core";
import type Redis from "ioredis";

/** Sinh mã OTP 6 chữ số ngẫu nhiên an toàn về mặt mật mã. */
export function generateSchoolEmailOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

/** Băm SHA-256 địa chỉ email trường đã chuẩn hóa để làm hậu tố khóa Redis không lộ email thô. */
export function hashSchoolEmailTarget(schoolEmail: string): string {
  return createHash("sha256").update(normalizeSchoolEmail(schoolEmail), "utf8").digest("hex");
}

/** Độ dài tối thiểu của khóa bí mật HMAC-SHA256 cho mã OTP 6 số ở môi trường production (T-112). */
export const OTP_HMAC_SECRET_MIN_LENGTH = 32;

/**
 * Băm mã OTP gắn với tài khoản và email trường để không dùng chéo mã giữa hai yêu cầu.
 * Khi cấu hình khóa bí mật (`OTP_HMAC_SECRET`), dùng HMAC-SHA256 để chống vét cạn ngoại tuyến
 * trên không gian 10^6 mã nếu lộ dữ liệu Redis. Ở production fail-closed nếu thiếu khóa đạt chuẩn.
 */
export function hashSchoolEmailOtp(
  userId: string,
  schoolEmail: string,
  code: string,
  hmacSecret?: string,
): string {
  const payload = `${userId}:${normalizeSchoolEmail(schoolEmail)}:${code}`;
  const trimmedSecret = hmacSecret?.trim() ?? "";
  if (process.env.NODE_ENV === "production" && trimmedSecret.length < OTP_HMAC_SECRET_MIN_LENGTH) {
    throw new Error(
      `OTP_HMAC_SECRET phải dài ít nhất ${OTP_HMAC_SECRET_MIN_LENGTH} ký tự khi chạy production.`,
    );
  }
  if (trimmedSecret !== "") {
    return createHmac("sha256", trimmedSecret).update(payload, "utf8").digest("hex");
  }
  return createHash("sha256").update(payload, "utf8").digest("hex");
}

/** So sánh hai mã băm 64 ký tự hex với thời gian không phụ thuộc vị trí sai khác (API-134). */
export function verifySchoolEmailOtpHash(expectedHex: string, candidateHex: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(expectedHex) || !/^[0-9a-f]{64}$/i.test(candidateHex)) {
    return false;
  }
  const expected = Buffer.from(expectedHex.toLowerCase(), "hex");
  const candidate = Buffer.from(candidateHex.toLowerCase(), "hex");
  return expected.length === candidate.length && timingSafeEqual(expected, candidate);
}

export interface IssueOtpChallengeInput {
  readonly userId: string;
  readonly schoolEmail: string;
  readonly universityId: string;
  readonly code: string;
}

export type OtpChallengeResult =
  { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSeconds: number };

export interface VerifyOtpChallengeInput {
  readonly userId: string;
  readonly schoolEmail: string;
  readonly code: string;
}

export type OtpVerifyResult =
  | { readonly status: "MATCH"; readonly universityId: string }
  | { readonly status: "INVALID" }
  | { readonly status: "EXPIRED" }
  | { readonly status: "MAX_ATTEMPTS" };

export interface SchoolEmailOtpStore {
  issueChallenge(input: IssueOtpChallengeInput): Promise<OtpChallengeResult>;
  rollbackChallenge(userId: string, schoolEmail: string): Promise<void>;
  verifyChallenge(input: VerifyOtpChallengeInput): Promise<OtpVerifyResult>;
}

export interface RedisSchoolEmailOtpStoreOptions {
  readonly hmacSecret?: string;
}

// Kiểm cooldown (1 lần/60s), giới hạn giờ (5 lần/3600s) theo cả userId lẫn school_email (D18)
// và ghi mã OTP (TTL 600s) nguyên tử trong 1 lần gọi.
const ISSUE_OTP_LUA = `
local otpKey = KEYS[1]
local userCooldownKey = KEYS[2]
local userHourlyKey = KEYS[3]
local emailCooldownKey = KEYS[4]
local emailHourlyKey = KEYS[5]

local email = ARGV[1]
local universityId = ARGV[2]
local codeHash = ARGV[3]
local ttlSeconds = tonumber(ARGV[4])
local cooldownSeconds = tonumber(ARGV[5])
local hourWindowSeconds = tonumber(ARGV[6])
local maxPerHour = tonumber(ARGV[7])

local userCooldownTtl = redis.call("TTL", userCooldownKey)
local emailCooldownTtl = redis.call("TTL", emailCooldownKey)
if userCooldownTtl > 0 or emailCooldownTtl > 0 then
  local retryAfter = userCooldownTtl
  if emailCooldownTtl > retryAfter then
    retryAfter = emailCooldownTtl
  end
  return {0, retryAfter}
end

local userHourly = tonumber(redis.call("GET", userHourlyKey) or "0")
local emailHourly = tonumber(redis.call("GET", emailHourlyKey) or "0")
if userHourly >= maxPerHour or emailHourly >= maxPerHour then
  local retryAfter = 0
  if userHourly >= maxPerHour then
    local ttl = redis.call("TTL", userHourlyKey)
    if ttl <= 0 then ttl = hourWindowSeconds end
    if ttl > retryAfter then retryAfter = ttl end
  end
  if emailHourly >= maxPerHour then
    local ttl = redis.call("TTL", emailHourlyKey)
    if ttl <= 0 then ttl = hourWindowSeconds end
    if ttl > retryAfter then retryAfter = ttl end
  end
  return {0, retryAfter}
end

redis.call("SET", userCooldownKey, "1", "EX", cooldownSeconds)
redis.call("SET", emailCooldownKey, "1", "EX", cooldownSeconds)

local nextUserHourly = redis.call("INCR", userHourlyKey)
if nextUserHourly == 1 or redis.call("TTL", userHourlyKey) < 0 then
  redis.call("EXPIRE", userHourlyKey, hourWindowSeconds)
end

local nextEmailHourly = redis.call("INCR", emailHourlyKey)
if nextEmailHourly == 1 or redis.call("TTL", emailHourlyKey) < 0 then
  redis.call("EXPIRE", emailHourlyKey, hourWindowSeconds)
end

redis.call("HSET", otpKey, "email", email, "universityId", universityId, "codeHash", codeHash, "attempts", "0")
redis.call("EXPIRE", otpKey, ttlSeconds)
return {1, 0}
`;

// Hoàn tác challenge khi gửi SMTP thất bại: xóa OTP + cooldown và hoàn lại lượt đếm theo giờ
// cho cả userId và school_email để lỗi SMTP không làm người dùng mất lượt trong 5 lần/giờ.
const ROLLBACK_OTP_LUA = `
local otpKey = KEYS[1]
local userCooldownKey = KEYS[2]
local userHourlyKey = KEYS[3]
local emailCooldownKey = KEYS[4]
local emailHourlyKey = KEYS[5]
local expectedEmail = ARGV[1]

local storedEmail = redis.call("HGET", otpKey, "email")
if not storedEmail or storedEmail == expectedEmail then
  redis.call("DEL", otpKey)
end
redis.call("DEL", userCooldownKey, emailCooldownKey)

local userCount = tonumber(redis.call("GET", userHourlyKey) or "0")
if userCount <= 1 then
  redis.call("DEL", userHourlyKey)
else
  redis.call("DECR", userHourlyKey)
end

local emailCount = tonumber(redis.call("GET", emailHourlyKey) or "0")
if emailCount <= 1 then
  redis.call("DEL", emailHourlyKey)
else
  redis.call("DECR", emailHourlyKey)
end

return 1
`;

// Đọc và tăng bộ đếm lần thử sai nguyên tử; xóa key ngay khi khớp hoặc đạt 5 lần sai.
// Phép quyết định khớp mã bắt buộc diễn ra bên trong Lua để cập nhật attempts/DEL nguyên tử,
// nên dùng vòng XOR hằng thời gian theo từng byte ngay trong Lua và không trả storedHash ra ngoài.
const VERIFY_OTP_LUA = `
local otpKey = KEYS[1]
local candidateEmail = ARGV[1]
local candidateHash = ARGV[2]
local maxAttempts = tonumber(ARGV[3])

local function constantTimeEqual(a, b)
  if type(a) ~= "string" or type(b) ~= "string" or #a ~= #b then
    return false
  end
  local diff = 0
  for i = 1, #a do
    diff = bit.bor(diff, bit.bxor(string.byte(a, i), string.byte(b, i)))
  end
  return diff == 0
end

if redis.call("EXISTS", otpKey) == 0 then
  return {"EXPIRED"}
end

local storedEmail = redis.call("HGET", otpKey, "email")
local universityId = redis.call("HGET", otpKey, "universityId")
local storedHash = redis.call("HGET", otpKey, "codeHash")
local attempts = tonumber(redis.call("HGET", otpKey, "attempts") or "0")

if not storedEmail or not universityId or not storedHash then
  redis.call("DEL", otpKey)
  return {"EXPIRED"}
end

if attempts >= maxAttempts then
  redis.call("DEL", otpKey)
  return {"MAX_ATTEMPTS"}
end

local nextAttempts = attempts + 1
if storedEmail == candidateEmail and constantTimeEqual(storedHash, candidateHash) then
  redis.call("DEL", otpKey)
  return {"MATCH", universityId}
end

if nextAttempts >= maxAttempts then
  redis.call("DEL", otpKey)
  return {"MAX_ATTEMPTS"}
end

redis.call("HSET", otpKey, "attempts", tostring(nextAttempts))
return {"INVALID", tostring(nextAttempts)}
`;

export function createRedisSchoolEmailOtpStore(
  redis: Redis,
  options: RedisSchoolEmailOtpStoreOptions = {},
): SchoolEmailOtpStore {
  const hmacSecret = options.hmacSecret;

  return {
    async issueChallenge(input) {
      const normalized = normalizeSchoolEmail(input.schoolEmail);
      const emailHash = hashSchoolEmailTarget(normalized);
      const codeHash = hashSchoolEmailOtp(input.userId, normalized, input.code, hmacSecret);
      const raw = (await redis.eval(
        ISSUE_OTP_LUA,
        5,
        schoolEmailOtpKey(input.userId),
        schoolEmailCooldownKey(input.userId),
        schoolEmailHourlyKey(input.userId),
        schoolEmailTargetCooldownKey(emailHash),
        schoolEmailTargetHourlyKey(emailHash),
        normalized,
        input.universityId,
        codeHash,
        String(SCHOOL_EMAIL_OTP_TTL_SECONDS),
        String(SCHOOL_EMAIL_OTP_RESEND_SECONDS),
        String(SCHOOL_EMAIL_OTP_HOUR_WINDOW_SECONDS),
        String(SCHOOL_EMAIL_OTP_MAX_PER_HOUR),
      )) as [number, number];

      if (Number(raw[0]) === 1) return { allowed: true };
      return { allowed: false, retryAfterSeconds: Math.max(1, Number(raw[1]) || 1) };
    },

    async rollbackChallenge(userId, schoolEmail) {
      const normalized = normalizeSchoolEmail(schoolEmail);
      const emailHash = hashSchoolEmailTarget(normalized);
      await redis.eval(
        ROLLBACK_OTP_LUA,
        5,
        schoolEmailOtpKey(userId),
        schoolEmailCooldownKey(userId),
        schoolEmailHourlyKey(userId),
        schoolEmailTargetCooldownKey(emailHash),
        schoolEmailTargetHourlyKey(emailHash),
        normalized,
      );
    },

    async verifyChallenge(input) {
      const normalized = normalizeSchoolEmail(input.schoolEmail);
      const candidateHash = hashSchoolEmailOtp(input.userId, normalized, input.code, hmacSecret);
      const raw = (await redis.eval(
        VERIFY_OTP_LUA,
        1,
        schoolEmailOtpKey(input.userId),
        normalized,
        candidateHash,
        String(SCHOOL_EMAIL_OTP_MAX_ATTEMPTS),
      )) as string[];

      const status = raw[0];
      if (status === "MATCH") {
        const universityId = raw[1] ?? "";
        if (universityId === "") return { status: "INVALID" };
        return { status: "MATCH", universityId };
      }
      if (status === "MAX_ATTEMPTS") return { status: "MAX_ATTEMPTS" };
      if (status === "EXPIRED") return { status: "EXPIRED" };
      return { status: "INVALID" };
    },
  };
}
