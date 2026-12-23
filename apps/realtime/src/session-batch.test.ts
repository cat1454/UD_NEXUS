import { describe, expect, it, vi } from "vitest";

import type { HandshakeSessionRecord } from "./session-auth";
import {
  SESSION_BATCH_CONCURRENCY,
  SESSION_BATCH_INTERVAL_MS,
  SESSION_BATCH_MAX,
  createBatchedSessionLookup,
  type FindSessionsByTokenHashes,
} from "./session-batch";

function sessionOf(tokenHash: string): HandshakeSessionRecord {
  const later = new Date("2027-01-01T00:00:00Z");
  return {
    id: `session-${tokenHash}`,
    userId: `user-${tokenHash}`,
    expiresAt: later,
    absoluteExpiresAt: later,
    revokedAt: null,
    user: { systemRole: "STUDENT", accountStatus: "ACTIVE", anonymizedAt: null },
  };
}

const findAll: FindSessionsByTokenHashes = (hashes) =>
  Promise.resolve(new Map(hashes.map((hash) => [hash, sessionOf(hash)])));
const hashes = (count: number) => Array.from({ length: count }, (_, index) => `h${index}`);

describe("createBatchedSessionLookup", () => {
  it("gộp các lượt tra cùng lúc và trả đúng phiên cho từng người", async () => {
    const findMany = vi.fn(findAll);
    const lookup = createBatchedSessionLookup(findMany);

    const found = await Promise.all(["a", "b", "a"].map(lookup));

    expect(found.map((session) => session?.id)).toEqual(["session-a", "session-b", "session-a"]);
    expect(findMany).toHaveBeenCalledExactlyOnceWith(["a", "b"]);
  });

  it("trả null cho token không có phiên, không ảnh hưởng người cùng lô", async () => {
    const lookup = createBatchedSessionLookup(() =>
      Promise.resolve(new Map([["co", sessionOf("co")]])),
    );

    const [known, unknown] = await Promise.all([lookup("co"), lookup("khong-co")]);

    expect(known?.id).toBe("session-co");
    expect(unknown).toBeNull();
  });

  it("không lưu đệm: lượt sau đọc lại nên thấy phiên vừa bị thu hồi", async () => {
    let revokedAt: Date | null = null;
    const lookup = createBatchedSessionLookup(([hash]) =>
      Promise.resolve(new Map([[hash!, { ...sessionOf(hash!), revokedAt }]])),
    );
    expect((await lookup("a"))?.revokedAt).toBeNull();

    revokedAt = new Date("2026-12-23T00:00:00Z");

    expect((await lookup("a"))?.revokedAt).toEqual(revokedAt);
  });

  it("lỗi CSDL chỉ làm hỏng lô đó, lượt sau tra lại được", async () => {
    const findMany = vi.fn(findAll).mockRejectedValueOnce(new Error("mất kết nối"));
    const lookup = createBatchedSessionLookup(findMany);

    const failed = await Promise.allSettled([lookup("a"), lookup("b")]);

    expect(failed.map((result) => result.status)).toEqual(["rejected", "rejected"]);
    await expect(lookup("a")).resolves.toMatchObject({ id: "session-a" });
  });

  it("người đến rải rác trong đợt dồn dập vẫn được gom vào lô kế tiếp", async () => {
    // Đồng hồ giả: máy CI chậm có thể nghỉ quá 10 ms giữa hai người và tách lô ngoài ý muốn.
    vi.useFakeTimers();
    try {
      const findMany = vi.fn(findAll);
      const lookup = createBatchedSessionLookup(findMany);
      const first = lookup("dau");
      await vi.advanceTimersByTimeAsync(0);
      await first;

      const later: Promise<unknown>[] = [];
      for (const hash of ["a", "b", "c"]) {
        later.push(lookup(hash));
        await vi.advanceTimersByTimeAsync(2);
      }
      expect(findMany).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(SESSION_BATCH_INTERVAL_MS);
      await Promise.all(later);

      expect(findMany.mock.calls.map(([batch]) => batch)).toEqual([["dau"], ["a", "b", "c"]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("giới hạn kích thước lô và số truy vấn song song, vẫn trả đủ mọi người", async () => {
    let running = 0;
    let peak = 0;
    const findMany = vi.fn<FindSessionsByTokenHashes>(async (batch) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running -= 1;
      return findAll(batch);
    });
    const lookup = createBatchedSessionLookup(findMany);
    const all = hashes(SESSION_BATCH_MAX * (SESSION_BATCH_CONCURRENCY + 2) + 1);

    const found = await Promise.all(all.map(lookup));

    expect(found.every((session, index) => session?.id === `session-${all[index]}`)).toBe(true);
    expect(peak).toBe(SESSION_BATCH_CONCURRENCY);
    expect(Math.max(...findMany.mock.calls.map(([batch]) => batch.length))).toBe(SESSION_BATCH_MAX);
  });
});
