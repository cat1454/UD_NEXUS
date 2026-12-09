// Lưu, giới hạn tốc độ và xác minh nguyên tử mã OTP 6 số email trường trên Redis (ADR-15).
import {
  SCHOOL_EMAIL_OTP_HOUR_WINDOW_SECONDS,
  SCHOOL_EMAIL_OTP_MAX_ATTEMPTS,
  SCHOOL_EMAIL_OTP_MAX_PER_HOUR,
  SCHOOL_EMAIL_OTP_RESEND_SECONDS,
  SCHOOL_EMAIL_OTP_TTL_SECONDS,
  hashSchoolEmailOtp,
  normalizeSchoolEmail,
  schoolEmailCooldownKey,
  schoolEmailHourlyKey,
  schoolEmailOtpKey,
  verifySchoolEmailOtpHash,
} from "@ud-nexus/core";
import type Redis from "ioredis";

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
  rollbackChallenge(userId: string): Promise<void>;
  verifyChallenge(input: VerifyOtpChallengeInput): Promise<OtpVerifyResult>;
}

// Kiểm cooldown (1 lần/60s), giới hạn giờ (5 lần/3600s) và ghi mã OTP (TTL 600s) trong 1 lần gọi.
const ISSUE_OTP_LUA = `
local otpKey = KEYS[1]
local cooldownKey = KEYS[2]
local hourlyKey = KEYS[3]

local email = ARGV[1]
local universityId = ARGV[2]
local codeHash = ARGV[3]
local ttlSeconds = tonumber(ARGV[4])
local cooldownSeconds = tonumber(ARGV[5])
local hourWindowSeconds = tonumber(ARGV[6])
local maxPerHour = tonumber(ARGV[7])

local cooldownTtl = redis.call("TTL", cooldownKey)
if cooldownTtl > 0 then
  return {0, cooldownTtl}
end

local currentHourly = tonumber(redis.call("GET", hourlyKey) or "0")
if currentHourly >= maxPerHour then
  local hourlyTtl = redis.call("TTL", hourlyKey)
  if hourlyTtl <= 0 then hourlyTtl = hourWindowSeconds end
  return {0, hourlyTtl}
end

redis.call("SET", cooldownKey, "1", "EX", cooldownSeconds)
local nextHourly = redis.call("INCR", hourlyKey)
if nextHourly == 1 then
  redis.call("EXPIRE", hourlyKey, hourWindowSeconds)
end

redis.call("HSET", otpKey, "email", email, "universityId", universityId, "codeHash", codeHash, "attempts", "0")
redis.call("EXPIRE", otpKey, ttlSeconds)
return {1, 0}
`;

// Đọc và tăng bộ đếm lần thử sai nguyên tử; xóa key ngay khi khớp hoặc vượt 5 lần thử.
const VERIFY_OTP_LUA = `
local otpKey = KEYS[1]
local candidateEmail = ARGV[1]
local candidateHash = ARGV[2]
local maxAttempts = tonumber(ARGV[3])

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
if storedEmail == candidateEmail and storedHash == candidateHash then
  redis.call("DEL", otpKey)
  return {"MATCH", universityId, storedHash}
end

if nextAttempts >= maxAttempts then
  redis.call("DEL", otpKey)
  return {"MAX_ATTEMPTS"}
end

redis.call("HSET", otpKey, "attempts", tostring(nextAttempts))
return {"INVALID", tostring(nextAttempts)}
`;

export function createRedisSchoolEmailOtpStore(redis: Redis): SchoolEmailOtpStore {
  return {
    async issueChallenge(input) {
      const normalized = normalizeSchoolEmail(input.schoolEmail);
      const codeHash = hashSchoolEmailOtp(input.userId, normalized, input.code);
      const raw = (await redis.eval(
        ISSUE_OTP_LUA,
        3,
        schoolEmailOtpKey(input.userId),
        schoolEmailCooldownKey(input.userId),
        schoolEmailHourlyKey(input.userId),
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

    async rollbackChallenge(userId) {
      await redis.del(schoolEmailOtpKey(userId), schoolEmailCooldownKey(userId));
    },

    async verifyChallenge(input) {
      const normalized = normalizeSchoolEmail(input.schoolEmail);
      const candidateHash = hashSchoolEmailOtp(input.userId, normalized, input.code);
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
        const storedHash = raw[2] ?? "";
        if (!verifySchoolEmailOtpHash(storedHash, candidateHash) || universityId === "") {
          return { status: "INVALID" };
        }
        return { status: "MATCH", universityId };
      }
      if (status === "MAX_ATTEMPTS") return { status: "MAX_ATTEMPTS" };
      if (status === "EXPIRED") return { status: "EXPIRED" };
      return { status: "INVALID" };
    },
  };
}
