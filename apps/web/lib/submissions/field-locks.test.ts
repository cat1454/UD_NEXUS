import type Redis from "ioredis";
import { describe, expect, it, vi } from "vitest";

import { createRedisSubmissionFieldLockStore } from "./field-locks";

const NOW = new Date("2027-01-10T10:00:00.000Z");

describe("createRedisSubmissionFieldLockStore (T-055)", () => {
  it("đặt khóa 60s, gia hạn, từ chối khi người khác giữ, nhả khóa và dọn danh sách khóa", async () => {
    const evalSpy = vi
      .fn()
      .mockResolvedValueOnce([1, "u-1", "Nguyễn Văn A", String(NOW.getTime() + 60_000)])
      .mockResolvedValueOnce([0, "u-1", "Nguyễn Văn A", String(NOW.getTime() + 45_000)])
      .mockResolvedValueOnce(-1)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce([
        "summary",
        "u-1",
        "Nguyễn Văn A",
        String(NOW.getTime() + 30_000),
        "problem",
        "u-2",
        "Trần Thị B",
        String(NOW.getTime() + 50_000),
      ]);
    const store = createRedisSubmissionFieldLockStore({ eval: evalSpy } as unknown as Redis);

    const acquired = await store.acquireOrRenew({
      submissionId: "sub-1",
      fieldKey: "summary",
      userId: "u-1",
      userName: "Nguyễn Văn A",
      now: NOW,
    });
    expect(acquired).toEqual({
      acquired: true,
      lock: {
        fieldKey: "summary",
        lockedByUserId: "u-1",
        lockedBy: "Nguyễn Văn A",
        expiresAt: "2027-01-10T10:01:00.000Z",
      },
    });
    expect(evalSpy).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("PEXPIRE"),
      2,
      "submission:field_lock:sub-1:summary",
      "submission:field_locks:sub-1",
      "summary",
      "u-1",
      "Nguyễn Văn A",
      "60000",
      String(NOW.getTime()),
      expect.any(String),
      "legacy",
    );

    const blocked = await store.acquireOrRenew({
      submissionId: "sub-1",
      fieldKey: "summary",
      userId: "u-2",
      userName: "Trần Thị B",
      now: NOW,
    });
    expect(blocked).toEqual({
      acquired: false,
      lock: {
        fieldKey: "summary",
        lockedByUserId: "u-1",
        lockedBy: "Nguyễn Văn A",
        expiresAt: "2027-01-10T10:00:45.000Z",
      },
    });

    expect(await store.release({ submissionId: "sub-1", fieldKey: "summary", userId: "u-2" })).toBe(
      "NOT_OWNER",
    );
    expect(await store.release({ submissionId: "sub-1", fieldKey: "summary", userId: "u-1" })).toBe(
      "RELEASED",
    );
    expect(await store.release({ submissionId: "sub-1", fieldKey: "summary", userId: "u-1" })).toBe(
      "NOT_FOUND",
    );

    // listActive trả về danh sách sắp theo fieldKey.
    expect(await store.listActive("sub-1", NOW)).toEqual([
      {
        fieldKey: "problem",
        lockedByUserId: "u-2",
        lockedBy: "Trần Thị B",
        expiresAt: "2027-01-10T10:00:50.000Z",
      },
      {
        fieldKey: "summary",
        lockedByUserId: "u-1",
        lockedBy: "Nguyễn Văn A",
        expiresAt: "2027-01-10T10:00:30.000Z",
      },
    ]);
  });

  it("chuẩn hóa UUID viết hoa về chữ thường khi gọi Redis EVAL cho acquire, release và listActive", async () => {
    const evalSpy = vi
      .fn()
      .mockResolvedValueOnce([1, "u-1", "SV A", String(NOW.getTime() + 60_000)])
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce([]);
    const store = createRedisSubmissionFieldLockStore({ eval: evalSpy } as unknown as Redis);
    const upperId = "01940000-0000-7000-8000-ABCDEF123456";
    const lowerId = upperId.toLowerCase();

    await store.acquireOrRenew({
      submissionId: upperId,
      fieldKey: "problem",
      userId: "u-1",
      userName: "SV A",
      now: NOW,
    });
    expect(evalSpy).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      2,
      `submission:field_lock:${lowerId}:problem`,
      `submission:field_locks:${lowerId}`,
      "problem",
      "u-1",
      "SV A",
      expect.any(String),
      expect.any(String),
      expect.any(String),
      "legacy",
    );

    await store.release({ submissionId: upperId, fieldKey: "problem", userId: "u-1" });
    expect(evalSpy).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      2,
      `submission:field_lock:${lowerId}:problem`,
      `submission:field_locks:${lowerId}`,
      "problem",
      "u-1",
      "legacy",
    );

    await store.listActive(upperId, NOW);
    expect(evalSpy).toHaveBeenNthCalledWith(
      3,
      expect.any(String),
      1,
      `submission:field_locks:${lowerId}`,
      `submission:field_lock:${lowerId}:`,
      String(NOW.getTime()),
    );
  });
});
