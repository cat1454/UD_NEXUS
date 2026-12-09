import type { Queue } from "bullmq";
import { describe, expect, it, vi } from "vitest";

import {
  JOB_ATTEMPTS,
  JobScheduleError,
  assertValidJobId,
  delayUntil,
  jobOptions,
  scheduleJob,
} from "./schedule";

const NOW = new Date("2026-12-09T08:00:00.000Z");

describe("delayUntil", () => {
  it("trả số mili giây tới mốc hẹn", () => {
    expect(delayUntil(new Date("2026-12-09T08:00:05.000Z"), NOW)).toBe(5_000);
  });

  it("mốc đúng bây giờ hoặc đã qua thì chạy ngay", () => {
    expect(delayUntil(NOW, NOW)).toBe(0);
    expect(delayUntil(new Date("2026-12-08T08:00:00.000Z"), NOW)).toBe(0);
  });

  it("từ chối ngày không hợp lệ", () => {
    expect(() => delayUntil(new Date("không phải ngày"), NOW)).toThrow(JobScheduleError);
  });
});

describe("assertValidJobId", () => {
  it.each(["publish-results-0b8e3f8e", "drop_session.42", "a"])("nhận %j", (id) => {
    expect(() => assertValidJobId(id)).not.toThrow();
  });

  it.each(["", "42", "-7", "round:1", "có dấu", "a b", "a/b"])("từ chối %j", (id) => {
    expect(() => assertValidJobId(id)).toThrow(JobScheduleError);
  });
});

describe("jobOptions", () => {
  it("đặt jobId, độ trễ, số lần thử và thời hạn giữ job", () => {
    expect(jobOptions("x-1", 1_000)).toMatchObject({
      jobId: "x-1",
      delay: 1_000,
      attempts: JOB_ATTEMPTS,
      backoff: { type: "exponential" },
      removeOnComplete: { age: 24 * 60 * 60 },
      removeOnFail: { age: 7 * 24 * 60 * 60 },
    });
  });
});

function fakeQueue(state?: string, removeError?: Error, stateAfterRemoveError = "active") {
  const remove = vi.fn(() => (removeError ? Promise.reject(removeError) : Promise.resolve()));
  const existing =
    state === undefined ? undefined : { getState: () => Promise.resolve(state), remove };
  const queue = {
    getJob: vi.fn(() => Promise.resolve(existing)),
    add: vi.fn(() => Promise.resolve({})),
    getJobState: vi.fn(() => Promise.resolve(stateAfterRemoveError)),
  };
  return { queue: queue as unknown as Queue, add: queue.add, remove };
}

describe("scheduleJob", () => {
  const request = {
    name: "publish-results",
    data: { roundId: "r1" },
    runAt: new Date("2026-12-09T09:00:00.000Z"),
    jobId: "publish-results-r1",
  };

  it("chưa có job thì thêm mới với độ trễ tính từ bây giờ", async () => {
    const { queue, add } = fakeQueue();
    await expect(scheduleJob(queue, request, NOW)).resolves.toBe("SCHEDULED");
    expect(add).toHaveBeenCalledWith(
      "publish-results",
      { roundId: "r1" },
      expect.objectContaining({ jobId: "publish-results-r1", delay: 3_600_000 }),
    );
  });

  it.each(["delayed", "waiting", "completed", "failed"])(
    "job cùng jobId đang %s thì gỡ rồi hẹn lại",
    async (state) => {
      const { queue, add, remove } = fakeQueue(state);
      await expect(scheduleJob(queue, request, NOW)).resolves.toBe("RESCHEDULED");
      expect(remove).toHaveBeenCalledOnce();
      expect(add).toHaveBeenCalledOnce();
    },
  );

  it("job đang chạy thì không gỡ, không thêm", async () => {
    const { queue, add, remove } = fakeQueue("active");
    await expect(scheduleJob(queue, request, NOW)).resolves.toBe("RUNNING");
    expect(remove).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });

  it("job bị Worker khóa ngay trước lúc gỡ thì trả RUNNING, không thêm", async () => {
    const locked = new Error("Job publish-results-r1 could not be removed because it is locked");
    const { queue, add } = fakeQueue("delayed", locked);
    await expect(scheduleJob(queue, request, NOW)).resolves.toBe("RUNNING");
    expect(add).not.toHaveBeenCalled();
  });

  it("gỡ lỗi vì lý do khác (vd. mất kết nối) thì ném lỗi, không thêm", async () => {
    const lost = new Error("Connection is closed.");
    const { queue, add } = fakeQueue("delayed", lost, "delayed");
    await expect(scheduleJob(queue, request, NOW)).rejects.toBe(lost);
    expect(add).not.toHaveBeenCalled();
  });

  it("job vừa bị gỡ ở nơi khác (unknown) thì thêm mới", async () => {
    const { queue, add, remove } = fakeQueue("unknown");
    await expect(scheduleJob(queue, request, NOW)).resolves.toBe("SCHEDULED");
    expect(remove).not.toHaveBeenCalled();
    expect(add).toHaveBeenCalledOnce();
  });

  it("jobId sai thì báo lỗi trước khi chạm Redis", async () => {
    const { queue, add } = fakeQueue();
    await expect(scheduleJob(queue, { ...request, jobId: "round:1" }, NOW)).rejects.toThrow(
      JobScheduleError,
    );
    expect(add).not.toHaveBeenCalled();
  });
});
