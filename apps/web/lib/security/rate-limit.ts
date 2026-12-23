// Giới hạn tần suất dùng chung: cửa sổ trượt trên Redis (Tab 2 "Giới hạn tần suất", T-049, ADR-28).
import { randomUUID } from "node:crypto";

import { ApiError, rateLimitKey, type RateLimitRule } from "@ud-nexus/core";
import type Redis from "ioredis";

import type { Endpoint } from "@/lib/api/endpoint";
import type { ApiHandler } from "@/lib/api/route";

import { resolveClientIp, type ClientIpSource } from "./client-ip";
import { logDiagnostic } from "@/lib/api/telemetry";

export type RateLimitResult =
  { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSeconds: number };

export interface RateLimiter {
  hit(rule: RateLimitRule, subject: string): Promise<RateLimitResult>;
}

const MS_PER_SECOND = 1000;

// Sorted set theo thời điểm (ms, lấy từ đồng hồ Redis để nhiều tiến trình Web đếm chung một mốc):
// bỏ phần tử ra khỏi cửa sổ, còn chỗ thì ghi lần này, hết chỗ thì trả thời gian tới khi phần tử cũ nhất
// rời cửa sổ. Lần bị từ chối không được ghi, nên chờ đủ Retry-After là thử lại được.
const SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
if redis.call('ZCARD', key) < limit then
  redis.call('ZADD', key, now, ARGV[3])
  redis.call('PEXPIRE', key, window)
  return {1, 0}
end
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
return {0, tonumber(oldest[2]) + window - now}
`;

export function createRedisRateLimiter(redis: Redis): RateLimiter {
  return {
    async hit(rule, subject) {
      const reply = (await redis.eval(
        SLIDING_WINDOW_SCRIPT,
        1,
        rateLimitKey(rule, subject),
        rule.limit,
        rule.windowSeconds * MS_PER_SECOND,
        randomUUID(),
      )) as [number, number];
      const [allowed, retryAfterMs] = reply;
      if (allowed === 1) return { allowed: true };
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / MS_PER_SECOND)),
      };
    },
  };
}

export interface RateLimitDeps {
  readonly limiter: () => RateLimiter;
  readonly clientIpSource: () => ClientIpSource;
}

const UNKNOWN_IP = "unknown";

/**
 * Bọc handler để đếm theo IP trước khi xử lý; vượt ngưỡng ném 429 RATE_LIMITED, `apiRoute` thêm
 * Retry-After. Redis lỗi thì cho request đi qua và ghi log: mất Redis không được khóa cả đăng nhập.
 */
export function withIpRateLimit<E extends Endpoint>(
  rule: RateLimitRule,
  handler: ApiHandler<E>,
  deps: RateLimitDeps,
): ApiHandler<E> {
  return async (input) => {
    const ip = resolveClientIp(input.request.headers, deps.clientIpSource()) ?? UNKNOWN_IP;
    const result = await hitOrAllow(deps.limiter(), rule, `ip:${ip}`, input.correlationId);
    if (!result.allowed) {
      throw new ApiError("RATE_LIMITED", {
        details: { retryAfterSeconds: result.retryAfterSeconds },
      });
    }
    return handler(input);
  };
}

/**
 * Đếm theo tài khoản đã xác thực; vượt ngưỡng ném 429 RATE_LIMITED. Redis lỗi thì cho đi qua như
 * {@link withIpRateLimit} (ADR-28).
 */
export async function enforceUserRateLimit(
  limiter: RateLimiter,
  rule: RateLimitRule,
  userId: string,
  correlationId: string | undefined,
): Promise<void> {
  const result = await hitOrAllow(limiter, rule, `user:${userId}`, correlationId);
  if (!result.allowed) {
    throw new ApiError("RATE_LIMITED", {
      details: { retryAfterSeconds: result.retryAfterSeconds },
    });
  }
}

async function hitOrAllow(
  limiter: RateLimiter,
  rule: RateLimitRule,
  subject: string,
  correlationId: string | undefined,
): Promise<RateLimitResult> {
  try {
    return await limiter.hit(rule, subject);
  } catch (error) {
    logDiagnostic(
      `Không đếm được giới hạn tần suất trên Redis, cho request đi qua (${rule.name})`,
      { correlationId, error },
    );
    return { allowed: true };
  }
}

/** Áp dụng bộ đếm sau khi route đã xác thực để khóa theo tài khoản thay vì IP. */
export async function enforceRateLimit(
  limiter: RateLimiter,
  rule: RateLimitRule,
  subject: string,
  correlationId: string,
): Promise<void> {
  const result = await hitOrAllow(limiter, rule, subject, correlationId);
  if (!result.allowed) {
    throw new ApiError("RATE_LIMITED", {
      details: { retryAfterSeconds: result.retryAfterSeconds },
    });
  }
}
