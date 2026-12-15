import type Redis from "ioredis";
import { describe, expect, it, vi } from "vitest";

import { readClientIpSource, resolveClientIp } from "@/lib/security/client-ip";

import { createRedisTeamInviteRateLimiter } from "./invite-rate-limit";

describe("createRedisTeamInviteRateLimiter & tích hợp client-ip dùng chung (T-022 + T-049)", () => {
  it("truyền đúng 2 khóa user/IP, ngưỡng mặc định 10/30 trong 3600s và hoàn trả đúng reservationId", async () => {
    const evalSpy = vi
      .fn()
      .mockResolvedValueOnce([1, 0])
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce([0, 1250])
      .mockResolvedValueOnce([0, 0]);
    const fakeRedis = { eval: evalSpy } as unknown as Redis;
    const limiter = createRedisTeamInviteRateLimiter(fakeRedis);

    const allowed = await limiter.reserveAttempt("u-1", "203.0.113.10");
    expect(allowed.allowed).toBe(true);
    if (!allowed.allowed || allowed.reservationId === null) {
      throw new Error("Kỳ vọng được cấp reservationId");
    }
    expect(evalSpy).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("ZREMRANGEBYSCORE"),
      2,
      "rate_limit:team_invite:user:u-1",
      "rate_limit:team_invite:ip:203.0.113.10",
      10,
      30,
      3_600_000,
      allowed.reservationId,
    );

    await limiter.releaseAttempt("u-1", "203.0.113.10", allowed.reservationId);
    expect(evalSpy).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("ZREM"),
      2,
      "rate_limit:team_invite:user:u-1",
      "rate_limit:team_invite:ip:203.0.113.10",
      allowed.reservationId,
    );

    // Làm tròn lên số giây chờ (1250ms -> 2s) và tối thiểu 1s khi retryAfterMs = 0.
    expect(await limiter.reserveAttempt("u-1", "203.0.113.10")).toEqual({
      allowed: false,
      retryAfterSeconds: 2,
    });
    expect(await limiter.reserveAttempt("u-1", "203.0.113.10")).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it("bỏ qua CF-Connecting-IP giả khi dùng nguồn direct hoặc forwarded từ lib/security/client-ip", () => {
    const directSource = readClientIpSource({});
    expect(
      resolveClientIp(
        new Headers({
          "cf-connecting-ip": "1.1.1.1",
          "x-forwarded-for": "9.9.9.9, 198.51.100.30",
        }),
        directSource,
      ),
    ).toBe("198.51.100.30");

    const forwardedSource = readClientIpSource({
      CLIENT_IP_SOURCE: "forwarded",
      TRUSTED_PROXY_IPS: "10.0.0.5, 172.16.0.0/12",
    });
    expect(
      resolveClientIp(
        new Headers({
          "cf-connecting-ip": "8.8.8.8",
          "x-forwarded-for": "1.1.1.1, 198.51.100.99, 172.18.0.3, 10.0.0.5",
        }),
        forwardedSource,
      ),
    ).toBe("198.51.100.99");
  });
});
