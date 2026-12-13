import { ApiError, RATE_LIMIT_RULES, type RateLimitRule } from "@ud-nexus/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { healthLiveEndpoint } from "@/lib/health/endpoints";

import type { ClientIpSource } from "./client-ip";
import { withIpRateLimit, type RateLimitResult, type RateLimiter } from "./rate-limit";

const cloudflare: ClientIpSource = { kind: "cloudflare" };

function fakeLimiter(result: RateLimitResult | Error) {
  const hit = vi.fn<RateLimiter["hit"]>(() =>
    result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
  );
  return { hit };
}

function route(limiter: RateLimiter, rule: RateLimitRule = RATE_LIMIT_RULES.login) {
  const handler = vi.fn(() => Response.json({ ok: true }));
  const GET = apiRoute(
    healthLiveEndpoint,
    withIpRateLimit(rule, handler, { limiter: () => limiter, clientIpSource: () => cloudflare }),
  );
  return { GET, handler };
}

const request = (ip?: string) =>
  new Request("http://localhost/api/v1/health/live", {
    headers: ip === undefined ? {} : { "cf-connecting-ip": ip },
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("withIpRateLimit", () => {
  it("còn lượt thì gọi handler và đếm theo IP thật", async () => {
    const limiter = fakeLimiter({ allowed: true });
    const { GET, handler } = route(limiter);

    const response = await GET(request("203.0.113.7"));

    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
    expect(limiter.hit).toHaveBeenCalledWith(RATE_LIMIT_RULES.login, "ip:203.0.113.7");
  });

  it("hết lượt trả 429 RATE_LIMITED kèm retryAfterSeconds và Retry-After, không gọi handler", async () => {
    const limiter = fakeLimiter({ allowed: false, retryAfterSeconds: 42 });
    const { GET, handler } = route(limiter);

    const response = await GET(request("203.0.113.7"));
    const body = (await response.json()) as { errorCode: string; details: unknown; hint: string };

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(body.errorCode).toBe("RATE_LIMITED");
    expect(body.details).toEqual({ retryAfterSeconds: 42 });
    expect(body.hint).toContain("42");
    expect(handler).not.toHaveBeenCalled();
  });

  it("không đọc được IP thì đếm chung vào nhóm unknown", async () => {
    const limiter = fakeLimiter({ allowed: true });
    const { GET } = route(limiter);

    await GET(request());

    expect(limiter.hit).toHaveBeenCalledWith(RATE_LIMIT_RULES.login, "ip:unknown");
  });

  it("Redis lỗi thì cho request đi qua và ghi log không chứa IP", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const limiter = fakeLimiter(new Error("Connection is closed."));
    const { GET, handler } = route(limiter);

    const response = await GET(request("203.0.113.7"));

    expect(response.status).toBe(200);
    expect(handler).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]?.[0])).not.toContain("203.0.113.7");
  });

  it("lỗi của handler không bị nuốt", async () => {
    const limiter = fakeLimiter({ allowed: true });
    const GET = apiRoute(
      healthLiveEndpoint,
      withIpRateLimit(
        RATE_LIMIT_RULES.login,
        () => {
          throw new ApiError("SERVICE_NOT_READY");
        },
        { limiter: () => limiter, clientIpSource: () => cloudflare },
      ),
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const response = await GET(request("203.0.113.7"));

    expect(response.status).toBe(503);
  });
});
