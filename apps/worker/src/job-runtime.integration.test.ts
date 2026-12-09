// Kiểm tra trên Redis thật (tiêu chí T-031): job hẹn giờ vẫn chạy sau khi Worker khởi động lại.
import { randomUUID } from "node:crypto";

import { Queue } from "bullmq";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { readRedisUrl } from "./config";
import { createJobRegistry, defineJob } from "./job-registry";
import { SCHEDULED_QUEUE, createJobRuntime, type JobRuntime } from "./job-runtime";
import type { Logger } from "./logger";
import { scheduleJob } from "./schedule";

const redisUrl = readRedisUrl(process.env);
// Tiền tố riêng cho mỗi lần chạy để không đụng dữ liệu thật hay lần chạy khác trên cùng Redis.
const prefix = `udn-test-${randomUUID().slice(0, 8)}`;

interface Run {
  readonly tag: string;
  readonly version: number;
  readonly at: number;
}
const runs: Run[] = [];
let handlerDelayMs = 0;
let finishedSlowJobs = 0;

const probe = defineJob({
  name: "probe",
  schema: z.object({ tag: z.string(), version: z.number().int() }),
  handle: async ({ tag, version }) => {
    runs.push({ tag, version, at: Date.now() });
    if (handlerDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, handlerDelayMs));
      finishedSlowJobs++;
    }
  },
});

const silentLogger: Logger = { info: () => {}, error: () => {} };
const started: JobRuntime[] = [];

function startWorker(): JobRuntime {
  const runtime = createJobRuntime({
    redisUrl,
    prefix,
    registry: createJobRegistry([probe]),
    logger: silentLogger,
  });
  started.push(runtime);
  return runtime;
}

function runsOf(tag: string): Run[] {
  return runs.filter((r) => r.tag === tag);
}

async function waitFor(check: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("Hết thời gian chờ điều kiện");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterAll(async () => {
  await Promise.all(started.map((r) => r.close()));
  const admin = new Queue(SCHEDULED_QUEUE, {
    connection: { url: redisUrl, maxRetriesPerRequest: null },
    prefix,
  });
  await admin.obliterate({ force: true });
  await admin.close();
});

describe("job hẹn giờ qua lần khởi động lại Worker", () => {
  it("job hẹn trước khi Worker tắt vẫn chạy đúng giờ ở Worker mới, đúng một lần", async () => {
    const first = startWorker();
    await first.worker.waitUntilReady();
    const runAt = new Date(Date.now() + 2_000);
    await scheduleJob(first.queue, {
      name: "probe",
      data: { tag: "restart", version: 1 },
      runAt,
      jobId: "probe-restart",
    });
    await first.close();

    const second = startWorker();
    await sleep(1_000);
    expect(runsOf("restart")).toEqual([]); // chưa tới giờ thì chưa chạy

    await waitFor(() => runsOf("restart").length > 0);
    expect(runsOf("restart")[0]?.at).toBeGreaterThanOrEqual(runAt.getTime());
    await sleep(500);
    expect(runsOf("restart")).toHaveLength(1);
    await second.close();
  });

  it("job đến hạn trong lúc không có Worker nào chạy thì chạy ngay khi Worker lên lại", async () => {
    const first = startWorker();
    await scheduleJob(first.queue, {
      name: "probe",
      data: { tag: "missed", version: 1 },
      runAt: new Date(Date.now() + 300),
      jobId: "probe-missed",
    });
    await first.close();

    await sleep(1_000); // job đã quá hạn khi chưa có Worker
    expect(runsOf("missed")).toEqual([]);

    const restartedAt = Date.now();
    const second = startWorker();
    await waitFor(() => runsOf("missed").length > 0, 5_000);
    expect(runsOf("missed")[0]!.at - restartedAt).toBeLessThan(5_000);
    expect(runsOf("missed")).toHaveLength(1);
    await second.close();
  });
});

describe("hẹn lại cùng jobId", () => {
  it("thay bản cũ: chỉ chạy một lần với dữ liệu mới, theo giờ mới", async () => {
    const runtime = startWorker();
    const job = { name: "probe", jobId: "probe-reschedule" };
    await expect(
      scheduleJob(runtime.queue, {
        ...job,
        data: { tag: "resched", version: 1 },
        runAt: new Date(Date.now() + 800),
      }),
    ).resolves.toBe("SCHEDULED");
    const newRunAt = new Date(Date.now() + 1_500);
    await expect(
      scheduleJob(runtime.queue, { ...job, data: { tag: "resched", version: 2 }, runAt: newRunAt }),
    ).resolves.toBe("RESCHEDULED");

    await waitFor(() => runsOf("resched").length > 0);
    await sleep(500);
    expect(runsOf("resched").map((r) => r.version)).toEqual([2]);
    expect(runsOf("resched")[0]!.at).toBeGreaterThanOrEqual(newRunAt.getTime());
    await runtime.close();
  });

  it("hẹn lại job đã chạy xong (quét bù chạy lần hai) thì chạy lại, handler phải idempotent", async () => {
    const runtime = startWorker();
    const request = {
      name: "probe",
      data: { tag: "again", version: 1 },
      jobId: "probe-again",
    };
    await scheduleJob(runtime.queue, { ...request, runAt: new Date() });
    await waitFor(() => runsOf("again").length === 1);
    await sleep(200); // để Worker ghi trạng thái completed

    await expect(scheduleJob(runtime.queue, { ...request, runAt: new Date() })).resolves.toBe(
      "RESCHEDULED",
    );
    await waitFor(() => runsOf("again").length === 2);
    await runtime.close();
  });
});

describe("dừng Worker", () => {
  it("close() chờ job đang chạy xong rồi mới trả về", async () => {
    handlerDelayMs = 700;
    const runtime = startWorker();
    await scheduleJob(runtime.queue, {
      name: "probe",
      data: { tag: "slow", version: 1 },
      runAt: new Date(),
      jobId: "probe-slow",
    });
    await waitFor(() => runsOf("slow").length === 1);
    await expect(
      scheduleJob(runtime.queue, {
        name: "probe",
        data: { tag: "slow", version: 2 },
        runAt: new Date(),
        jobId: "probe-slow",
      }),
    ).resolves.toBe("RUNNING");

    await runtime.close();
    expect(finishedSlowJobs).toBe(1);
    handlerDelayMs = 0;
  });
});

describe("job không xử lý được", () => {
  it("tên job không có handler thì thất bại ngay, không thử lại", async () => {
    const runtime = startWorker();
    const job = await runtime.queue.add("khong-co", {}, { jobId: "unknown-1", attempts: 5 });
    await expect.poll(() => job.isFailed(), { timeout: 5_000 }).toBe(true);
    const failed = await runtime.queue.getJob("unknown-1");
    expect(failed?.attemptsMade).toBe(1);
    expect(failed?.failedReason).toMatch(/Không có handler/);
    await runtime.close();
  });
});
