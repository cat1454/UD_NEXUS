import { RATE_LIMIT_RULES } from "@ud-nexus/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { enforceAccountWriteLimit } from "./account-write-limit";
import type { RateLimiter } from "./rate-limit";

vi.unmock("@/lib/security/account-write-limit");

const USER_ID = "0193f3a0-7c2e-7b4a-9d1e-2f6a8b0c4d5e";
const post = () => new Request("http://localhost/", { method: "POST" });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("enforceAccountWriteLimit (T-502)", () => {
  it("đếm theo tài khoản, không theo IP", async () => {
    const hit = vi.fn<RateLimiter["hit"]>().mockResolvedValue({ allowed: true });

    await enforceAccountWriteLimit(post(), USER_ID, { hit });

    expect(hit).toHaveBeenCalledExactlyOnceWith(RATE_LIMIT_RULES.accountWrite, `user:${USER_ID}`);
  });

  it("một Request xác thực hai lần chỉ tính một lượt", async () => {
    const hit = vi.fn<RateLimiter["hit"]>().mockResolvedValue({ allowed: true });
    const request = post();

    await enforceAccountWriteLimit(request, USER_ID, { hit });
    await enforceAccountWriteLimit(request, USER_ID, { hit });
    await enforceAccountWriteLimit(post(), USER_ID, { hit });

    expect(hit).toHaveBeenCalledTimes(2);
  });

  it("hết lượt thì ném RATE_LIMITED kèm thời gian chờ", async () => {
    const hit = vi
      .fn<RateLimiter["hit"]>()
      .mockResolvedValue({ allowed: false, retryAfterSeconds: 12 });

    await expect(enforceAccountWriteLimit(post(), USER_ID, { hit })).rejects.toMatchObject({
      errorCode: "RATE_LIMITED",
      details: { retryAfterSeconds: 12 },
      hint: "Thử lại sau 12 giây.",
    });
  });

  it("chưa cấu hình được Redis thì cho qua và ghi log (ADR-28)", async () => {
    vi.stubEnv("REDIS_URL", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(enforceAccountWriteLimit(post(), USER_ID)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]?.[0])).not.toContain(USER_ID);
  });
});
