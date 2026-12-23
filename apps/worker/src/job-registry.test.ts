import { DelayedError, UnrecoverableError, type Job } from "bullmq";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createJobRegistry, createProcessor, defineJob, type JobContext } from "./job-registry";

const moveToDelayed = vi.fn((_timestamp: number, _token?: string) => Promise.resolve());

function fakeJob(name: string, data: unknown, attemptsMade = 0): Job {
  return { id: `${name}-1`, name, data, attemptsMade, moveToDelayed } as unknown as Job;
}

const publish = defineJob({
  name: "publish-results",
  schema: z.object({ roundId: z.uuid() }),
  handle: vi.fn<(data: { roundId: string }, context: JobContext) => Promise<void>>(),
});

describe("createJobRegistry", () => {
  it("tra được job theo tên", () => {
    expect(createJobRegistry([publish]).get("publish-results")).toBe(publish);
  });

  it("từ chối tên job trùng", () => {
    expect(() => createJobRegistry([publish, publish])).toThrow(/hai lần/);
  });

  it.each(["Publish", "publish:results", "1-job", "", "có-dấu"])(
    "từ chối tên job không hợp lệ %j",
    (name) => {
      expect(() => createJobRegistry([{ ...publish, name }])).toThrow(/chữ thường/);
    },
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createProcessor", () => {
  const roundId = "0b8e3f8e-2a6c-4f0e-9a51-6b1f4f2f6a10";

  it("gọi handler với dữ liệu đã qua lược đồ và ngữ cảnh lần chạy", async () => {
    const handle = vi.fn(async () => {});
    const processor = createProcessor(createJobRegistry([{ ...publish, handle }]));

    await processor(fakeJob("publish-results", { roundId, extra: "bỏ" }, 2), "token");

    expect(handle).toHaveBeenCalledWith(
      { roundId },
      expect.objectContaining({ jobId: "publish-results-1", attemptsMade: 2 }),
    );
  });

  it("job không có handler thì lỗi không thử lại", async () => {
    const processor = createProcessor(createJobRegistry([]));
    await expect(processor(fakeJob("unknown-job", {}), "token")).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
  });

  it("dữ liệu sai lược đồ thì lỗi không thử lại, không gọi handler", async () => {
    const handle = vi.fn(async () => {});
    const processor = createProcessor(createJobRegistry([{ ...publish, handle }]));

    await expect(
      processor(fakeJob("publish-results", { roundId: "khong-phai-uuid" }), "token"),
    ).rejects.toBeInstanceOf(UnrecoverableError);
    expect(handle).not.toHaveBeenCalled();
  });

  it("thông điệp dữ liệu sai lược đồ bằng tiếng Việt", async () => {
    const processor = createProcessor(createJobRegistry([publish]));

    await expect(
      processor(fakeJob("publish-results", { roundId: "khong-phai-uuid" }), "token"),
    ).rejects.toThrow(/không hợp lệ/);
  });

  it("postpone dời chính job bằng khóa của lần chạy rồi dừng bằng DelayedError", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-09T08:00:00.000Z") });
    const later = new Date("2026-12-09T10:00:00.000Z");
    const processor = createProcessor(
      createJobRegistry([{ ...publish, handle: (_data, context) => context.postpone(later) }]),
    );

    await expect(
      processor(fakeJob("publish-results", { roundId }), "token-1"),
    ).rejects.toBeInstanceOf(DelayedError);
    expect(moveToDelayed).toHaveBeenCalledWith(later.getTime(), "token-1");
  });

  describe("kiểm mốc của postpone", () => {
    const now = new Date("2026-12-09T08:00:00.000Z");
    const postponeTo = (runAt: Date) =>
      createProcessor(
        createJobRegistry([{ ...publish, handle: (_data, context) => context.postpone(runAt) }]),
      )(fakeJob("publish-results", { roundId }), "token-1");

    beforeEach(() => moveToDelayed.mockClear());

    it("mốc đã qua thì dời về bây giờ để chạy lại ngay", async () => {
      vi.useFakeTimers({ now });
      await expect(postponeTo(new Date("2026-12-08T08:00:00.000Z"))).rejects.toBeInstanceOf(
        DelayedError,
      );
      expect(moveToDelayed).toHaveBeenCalledWith(now.getTime(), "token-1");
    });

    it("Invalid Date thì job thất bại luôn, không dời", async () => {
      await expect(postponeTo(new Date("không phải ngày"))).rejects.toBeInstanceOf(
        UnrecoverableError,
      );
      expect(moveToDelayed).not.toHaveBeenCalled();
    });
  });

  it("lỗi của handler giữ nguyên để BullMQ thử lại", async () => {
    const failure = new Error("CSDL tạm mất kết nối");
    const processor = createProcessor(
      createJobRegistry([{ ...publish, handle: async () => Promise.reject(failure) }]),
    );

    const run = processor(fakeJob("publish-results", { roundId }), "token");
    await expect(run).rejects.toBe(failure);
    await expect(run).rejects.not.toBeInstanceOf(UnrecoverableError);
  });
});
