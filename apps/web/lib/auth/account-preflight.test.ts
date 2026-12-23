import { apiRoute } from "@/lib/api/route";
import { saveSubmissionDraftEndpoint } from "@/lib/submissions/endpoints";
import { createSaveSubmissionDraftHandler } from "@/lib/submissions/handlers";
import { ApiError, RATE_LIMIT_RULES } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as guard from "./guard";
import type { RateLimiter } from "@/lib/security/rate-limit";

import { accountWritePreflight } from "./account-preflight";

const USER_ID = "0193f3a0-7c2e-7b4a-9d1e-2f6a8b0c4d5e";
const prisma = {} as PrismaClient;

function preflight(hit: RateLimiter["hit"]) {
  return accountWritePreflight(RATE_LIMIT_RULES.submissionDraft, {
    prisma: () => prisma,
    now: () => new Date(0),
    limiter: () => ({ hit }),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("accountWritePreflight (T-112 M-1, M-3)", () => {
  it("chưa đăng nhập thì ném lỗi xác thực và không đếm hạn mức", async () => {
    vi.spyOn(guard, "requireSession").mockRejectedValue(new ApiError("UNAUTHENTICATED"));
    const hit = vi.fn<RateLimiter["hit"]>();

    await expect(preflight(hit)(new Request("http://localhost/"), "c")).rejects.toMatchObject({
      errorCode: "UNAUTHENTICATED",
    });
    expect(hit).not.toHaveBeenCalled();
  });

  it("đếm theo tài khoản và ném RATE_LIMITED kèm retryAfterSeconds khi hết lượt", async () => {
    vi.spyOn(guard, "requireSession").mockResolvedValue({ userId: USER_ID } as never);
    const hit = vi.fn<RateLimiter["hit"]>(() =>
      Promise.resolve({ allowed: false, retryAfterSeconds: 7 }),
    );

    await expect(preflight(hit)(new Request("http://localhost/"), "c")).rejects.toMatchObject({
      errorCode: "RATE_LIMITED",
      details: { retryAfterSeconds: 7 },
    });
    expect(hit).toHaveBeenCalledWith(RATE_LIMIT_RULES.submissionDraft, `user:${USER_ID}`);
  });

  it("Redis lỗi thì cho đi qua (ADR-28)", async () => {
    const fakeSession = { userId: USER_ID } as never;
    vi.spyOn(guard, "requireSession").mockResolvedValue(fakeSession);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const hit = vi.fn<RateLimiter["hit"]>(() => Promise.reject(new Error("down")));
    const request = new Request("http://localhost/");

    await expect(preflight(hit)(request, "c")).resolves.toBeUndefined();
  });
  it("kiểm lại phiên bị thu hồi sau preflight trước khi ghi", async () => {
    const check = vi
      .spyOn(guard, "requireSession")
      .mockResolvedValueOnce({ userId: USER_ID } as never)
      .mockRejectedValueOnce(new ApiError("UNAUTHENTICATED"));
    const hit = vi.fn<RateLimiter["hit"]>(() =>
      Promise.resolve({ allowed: true, retryAfterSeconds: 0 }),
    );
    const route = apiRoute(
      saveSubmissionDraftEndpoint,
      createSaveSubmissionDraftHandler({
        prisma: () => prisma,
        now: () => new Date(0),
        fieldLockStore: () => {
          throw Error("unreachable");
        },
      }),
      { beforeBody: preflight(hit) },
    );
    const res = await route(
      new Request("http://localhost/", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ baseVersion: 0, fields: {} }),
      }),
      { params: Promise.resolve({ submissionId: USER_ID }) },
    );
    expect(res.status).toBe(401);
    expect(check).toHaveBeenCalledTimes(2);
    expect(hit).toHaveBeenCalledTimes(1);
  });
});
