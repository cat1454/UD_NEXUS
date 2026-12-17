import { randomUUID } from "node:crypto";

import { rateLimitKey, readRedisUrl, type RateLimitRule } from "@ud-nexus/core";
import Redis from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createRedisRateLimiter } from "./rate-limit";

// Cửa sổ ngắn để test chờ được hết cửa sổ; tên quy tắc ngẫu nhiên để không đụng khóa thật.
const WINDOW_SECONDS = 1;
const rule: RateLimitRule = {
  name: `test-${randomUUID()}`,
  limit: 2,
  windowSeconds: WINDOW_SECONDS,
};
const subject = "ip:203.0.113.7";

let redis: Redis;

beforeAll(() => {
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
});

afterAll(async () => {
  await redis.del(rateLimitKey(rule, subject), rateLimitKey(rule, "ip:198.51.100.1"));
  await redis.quit();
});

describe("createRedisRateLimiter (Redis thật)", () => {
  it("cho đủ ngưỡng, chặn lần vượt kèm thời gian chờ, mở lại sau cửa sổ", async () => {
    const limiter = createRedisRateLimiter(redis);

    expect(await limiter.hit(rule, subject)).toEqual({ allowed: true });
    expect(await limiter.hit(rule, subject)).toEqual({ allowed: true });
    expect(await limiter.hit(rule, subject)).toEqual({ allowed: false, retryAfterSeconds: 1 });

    // Đối tượng khác có bộ đếm riêng.
    expect(await limiter.hit(rule, "ip:198.51.100.1")).toEqual({ allowed: true });

    await new Promise((resolve) => setTimeout(resolve, WINDOW_SECONDS * 1000 + 50));
    expect(await limiter.hit(rule, subject)).toEqual({ allowed: true });
  });

  it("khóa có hạn sống bằng cửa sổ để Redis tự dọn", async () => {
    const limiter = createRedisRateLimiter(redis);
    const key = rateLimitKey(rule, subject);

    await limiter.hit(rule, subject);
    const ttl = await redis.pttl(key);

    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(WINDOW_SECONDS * 1000);
  });

  it("nhiều request đồng thời không vượt ngưỡng", async () => {
    const limiter = createRedisRateLimiter(redis);
    const burstRule: RateLimitRule = { ...rule, name: `${rule.name}-burst`, limit: 5 };

    const results = await Promise.all(
      Array.from({ length: 20 }, () => limiter.hit(burstRule, subject)),
    );

    expect(results.filter((result) => result.allowed)).toHaveLength(5);
    await redis.del(rateLimitKey(burstRule, subject));
  });
});

it("T-112: concurrent requests share exactly one quota", async () => {
  const quota = { ...rule, name: "test-" + randomUUID(), windowSeconds: 60 };
  const limiter = createRedisRateLimiter(redis);
  try {
    const clients = [limiter, createRedisRateLimiter(redis)];
    const hits = await Promise.all(
      clients.flatMap((client) => Array.from({ length: 4 }, () => client.hit(quota, subject))),
    );
    expect(hits.filter((h) => h.allowed)).toHaveLength(quota.limit);
    expect(hits.every((h) => h.allowed || h.retryAfterSeconds > 0)).toBe(true);
  } finally {
    await redis.del(rateLimitKey(quota, subject));
  }
});
