import { describe, expect, it, vi } from "vitest";

import { createRedisSubmissionFieldLockStore } from "./field-lock-store";

const NOW = new Date("2027-01-10T10:00:00.000Z");

describe("field-lock-store renew (T-056)", () => {
  it("gia hạn khóa của chính mình, báo NOT_FOUND khi hết hạn và NOT_OWNER khi sang người khác", async () => {
    const evalSpy = vi
      .fn()
      .mockResolvedValueOnce([1, "u-1", "A", String(NOW.getTime() + 60_000)])
      .mockResolvedValueOnce([0, "", "", "0"])
      .mockResolvedValueOnce([-1, "u-2", "", "0"]);
    const store = createRedisSubmissionFieldLockStore({ eval: evalSpy });
    const input = { submissionId: "S-1", fieldKey: "summary", userId: "u-1", now: NOW };

    const renewed = await store.renew(input);
    const gone = await store.renew(input);
    const taken = await store.renew(input);

    expect(renewed).toEqual({
      status: "RENEWED",
      lock: {
        fieldKey: "summary",
        lockedByUserId: "u-1",
        lockedBy: "A",
        expiresAt: new Date(NOW.getTime() + 60_000).toISOString(),
      },
    });
    expect(gone).toEqual({ status: "NOT_FOUND" });
    expect(taken).toEqual({ status: "NOT_OWNER" });
    // Khóa Redis dùng id đã chuẩn hóa chữ thường; TTL mặc định 60 giây.
    expect(evalSpy.mock.calls[0]?.[2]).toBe("submission:field_lock:s-1:summary");
    expect(evalSpy.mock.calls[0]?.[6]).toBe("60000");
  });
});
