// Bộ giới hạn tần suất nhập mã mời sai trên Redis sliding window cho API-24 (U06, T-022):
// - 10 lần nhập sai / giờ / tài khoản và 30 lần nhập sai / giờ / IP.
// - Dùng 1 script Lua nguyên tử đặt chỗ trước khi đối chiếu CSDL và hoàn trả (ZREM) khi mã hợp lệ,
//   để nhiều request nhập sai đồng thời không bao giờ vượt ngưỡng, còn lượt gia nhập đúng không bị đếm sai.
// - IP client dùng chung từ `@/lib/security/client-ip` (T-049 / ADR-28), không duy trì cơ chế IP riêng.
import { randomUUID } from "node:crypto";

import {
  TEAM_INVITE_MAX_FAILED_PER_IP_PER_HOUR,
  TEAM_INVITE_MAX_FAILED_PER_USER_PER_HOUR,
  TEAM_INVITE_RATE_LIMIT_WINDOW_SECONDS,
  teamInviteIpRateLimitKey,
  teamInviteUserRateLimitKey,
} from "@ud-nexus/core";
import type Redis from "ioredis";

const MS_PER_SECOND = 1000;
export const UNKNOWN_CLIENT_IP = "unknown";

export type TeamInviteRateLimitDecision =
  | { readonly allowed: true; readonly reservationId: string | null }
  | { readonly allowed: false; readonly retryAfterSeconds: number };

export interface TeamInviteRateLimiter {
  reserveAttempt(userId: string, clientIp: string): Promise<TeamInviteRateLimitDecision>;
  releaseAttempt(userId: string, clientIp: string, reservationId: string): Promise<void>;
}

export interface RedisTeamInviteRateLimiterOptions {
  readonly userLimit?: number;
  readonly ipLimit?: number;
  readonly windowSeconds?: number;
}

// Script Lua nguyên tử trên 2 sorted set (user + IP), dùng đồng hồ Redis TIME:
// 1) Dọn mọi bản ghi đã rời cửa sổ trượt.
// 2) Nếu user HOẶC IP đã đạt ngưỡng, không thêm bản ghi mới và trả {0, maxRetryAfterMs}.
// 3) Nếu cả hai còn chỗ, ghi cùng reservationId vào cả hai sorted set, đặt PEXPIRE và trả {1, 0}.
const RESERVE_FAILED_ATTEMPT_SCRIPT = `
local userKey = KEYS[1]
local ipKey = KEYS[2]
local userLimit = tonumber(ARGV[1])
local ipLimit = tonumber(ARGV[2])
local windowMs = tonumber(ARGV[3])
local memberId = ARGV[4]

local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local cutoff = now - windowMs

redis.call('ZREMRANGEBYSCORE', userKey, '-inf', cutoff)
redis.call('ZREMRANGEBYSCORE', ipKey, '-inf', cutoff)

local userCount = redis.call('ZCARD', userKey)
local ipCount = redis.call('ZCARD', ipKey)

if userCount >= userLimit or ipCount >= ipLimit then
  local retryMs = 0
  if userCount >= userLimit then
    local oldestUser = redis.call('ZRANGE', userKey, 0, 0, 'WITHSCORES')
    if oldestUser[2] ~= nil then
      local waitUser = tonumber(oldestUser[2]) + windowMs - now
      if waitUser > retryMs then retryMs = waitUser end
    end
  end
  if ipCount >= ipLimit then
    local oldestIp = redis.call('ZRANGE', ipKey, 0, 0, 'WITHSCORES')
    if oldestIp[2] ~= nil then
      local waitIp = tonumber(oldestIp[2]) + windowMs - now
      if waitIp > retryMs then retryMs = waitIp end
    end
  end
  return {0, retryMs}
end

redis.call('ZADD', userKey, now, memberId)
redis.call('PEXPIRE', userKey, windowMs)
redis.call('ZADD', ipKey, now, memberId)
redis.call('PEXPIRE', ipKey, windowMs)
return {1, 0}
`;

const RELEASE_ATTEMPT_SCRIPT = `
redis.call('ZREM', KEYS[1], ARGV[1])
redis.call('ZREM', KEYS[2], ARGV[1])
return 1
`;

export function createRedisTeamInviteRateLimiter(
  redis: Redis,
  options: RedisTeamInviteRateLimiterOptions = {},
): TeamInviteRateLimiter {
  const userLimit = options.userLimit ?? TEAM_INVITE_MAX_FAILED_PER_USER_PER_HOUR;
  const ipLimit = options.ipLimit ?? TEAM_INVITE_MAX_FAILED_PER_IP_PER_HOUR;
  const windowSeconds = options.windowSeconds ?? TEAM_INVITE_RATE_LIMIT_WINDOW_SECONDS;
  const windowMs = windowSeconds * MS_PER_SECOND;

  return {
    async reserveAttempt(userId, clientIp) {
      const reservationId = randomUUID();
      const reply = (await redis.eval(
        RESERVE_FAILED_ATTEMPT_SCRIPT,
        2,
        teamInviteUserRateLimitKey(userId),
        teamInviteIpRateLimitKey(clientIp),
        userLimit,
        ipLimit,
        windowMs,
        reservationId,
      )) as [number, number];

      const [allowed, retryAfterMs] = reply;
      if (allowed === 1) {
        return { allowed: true, reservationId };
      }
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / MS_PER_SECOND)),
      };
    },

    async releaseAttempt(userId, clientIp, reservationId) {
      await redis.eval(
        RELEASE_ATTEMPT_SCRIPT,
        2,
        teamInviteUserRateLimitKey(userId),
        teamInviteIpRateLimitKey(clientIp),
        reservationId,
      );
    },
  };
}
