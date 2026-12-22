// Kiểm tra trên Redis thật (tiêu chí T-031): job hẹn giờ vẫn chạy sau khi Worker khởi động lại.
// Mốc giờ để dư vài giây để CI chậm vẫn ổn định; điều kiện chờ dùng thăm dò thay vì ngủ cố định.
import { randomUUID } from "node:crypto";

import { readRedisUrl } from "@ud-nexus/core";
import { Queue } from "bullmq";
import { afterAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { createJobRegistry, defineJob } from "./job-registry";
import { SCHEDULED_QUEUE, createJobRuntime, type JobRuntime } from "./job-runtime";
import type { Logger } from "./logger";
import { JOB_ATTEMPTS, cancelJob, scheduleDaily, scheduleJob, schedulePolling } from "./schedule";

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

// Giả lập handler đọc mốc giờ trong CSDL: mốc `until` muộn hơn lúc job chạy thì tự dời.
const postponing = defineJob({
  name: "postponing",
  schema: z.object({ tag: z.string(), until: z.number() }),
  handle: async ({ tag, until }, context) => {
    if (Date.now() < until) await context.postpone(new Date(until));
    runs.push({ tag, version: context.attemptsMade, at: Date.now() });
  },
});

const silentLogger: Logger = { info: () => {}, error: () => {} };
const open: JobRuntime[] = [];

function startWorker(): JobRuntime {
  const runtime = createJobRuntime({
    redisUrl,
    prefix,
    registry: createJobRegistry([probe, postponing]),
    logger: silentLogger,
  });
  open.push(runtime);
  return runtime;
}

function runsOf(tag: string): Run[] {
  return runs.filter((r) => r.tag === tag);
}

async function waitFor(check: () => boolean, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("Hết thời gian chờ điều kiện");
    await sleep(50);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

afterAll(async () => {
  await Promise.all(open.map((r) => r.close()));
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
    const runAt = new Date(Date.now() + 4_000);
    await scheduleJob(first.queue, {
      name: "probe",
      data: { tag: "restart", version: 1 },
      runAt,
      jobId: "probe-restart",
    });
    await first.close();

    const second = startWorker();
    await second.worker.waitUntilReady();
    // Worker mới đã chạy nhưng chưa tới giờ thì job chưa chạy.
    if (Date.now() < runAt.getTime() - 500) {
      await sleep(300);
      expect(runsOf("restart")).toEqual([]);
    }

    await waitFor(() => runsOf("restart").length > 0);
    expect(runsOf("restart")[0]!.at).toBeGreaterThanOrEqual(runAt.getTime());
    await sleep(500);
    expect(runsOf("restart")).toHaveLength(1);
    await second.close();
  });

  it("Worker chết không kịp đóng (mất kết nối) thì Worker mới vẫn chạy job hẹn giờ", async () => {
    const crashed = createJobRuntime({
      redisUrl,
      prefix,
      registry: createJobRegistry([probe]),
      logger: silentLogger,
    });
    await crashed.worker.waitUntilReady();
    const runAt = new Date(Date.now() + 1_500);
    await scheduleJob(crashed.queue, {
      name: "probe",
      data: { tag: "crash", version: 1 },
      runAt,
      jobId: "probe-crash",
    });
    // Ngắt kết nối thẳng, không chạy close(): giống tiến trình bị SIGKILL.
    await Promise.all([crashed.worker.disconnect(), crashed.queue.disconnect()]);

    const second = startWorker();
    await waitFor(() => runsOf("crash").length > 0);
    expect(runsOf("crash")[0]!.at).toBeGreaterThanOrEqual(runAt.getTime());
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

    const second = startWorker();
    await waitFor(() => runsOf("missed").length > 0);
    await sleep(300);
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
        runAt: new Date(Date.now() + 5_000),
      }),
    ).resolves.toBe("SCHEDULED");
    const newRunAt = new Date(Date.now() + 1_000);
    await expect(
      scheduleJob(runtime.queue, { ...job, data: { tag: "resched", version: 2 }, runAt: newRunAt }),
    ).resolves.toBe("RESCHEDULED");

    await waitFor(() => runsOf("resched").length > 0);
    expect(runsOf("resched").map((r) => r.version)).toEqual([2]);
    expect(runsOf("resched")[0]!.at).toBeGreaterThanOrEqual(newRunAt.getTime());
    await runtime.close();
  });

  it("hẹn lại job đã chạy xong (quét bù chạy lần hai) thì chạy lại, handler phải idempotent", async () => {
    const runtime = startWorker();
    const request = { name: "probe", data: { tag: "again", version: 1 }, jobId: "probe-again" };
    await scheduleJob(runtime.queue, { ...request, runAt: new Date() });
    await expect
      .poll(() => runtime.queue.getJobState("probe-again"), { timeout: 10_000 })
      .toBe("completed");

    await expect(scheduleJob(runtime.queue, { ...request, runAt: new Date() })).resolves.toBe(
      "RESCHEDULED",
    );
    await waitFor(() => runsOf("again").length === 2);
    await runtime.close();
  });

  it("handler dời chính job tới mốc mới (postpone) thì chạy lại đúng mốc đó, không tính lần thử", async () => {
    const runtime = startWorker();
    const until = Date.now() + 1_500;
    await scheduleJob(runtime.queue, {
      name: "postponing",
      data: { tag: "postpone", until },
      runAt: new Date(),
      jobId: "postponing-1",
    });

    await waitFor(() => runsOf("postpone").length > 0);
    expect(runsOf("postpone")[0]!.at).toBeGreaterThanOrEqual(until);
    expect(runsOf("postpone").map((r) => r.version)).toEqual([0]); // attemptsMade vẫn là 0
    await expect
      .poll(() => runtime.queue.getJobState("postponing-1"), { timeout: 10_000 })
      .toBe("completed");
    await runtime.close();
  });
});

describe("quét bù và hủy", () => {
  it("hẹn lại đúng yêu cầu cũ thì giữ nguyên job (UNCHANGED), job vẫn chạy đúng một lần", async () => {
    const runtime = startWorker();
    const request = {
      name: "probe",
      data: { tag: "unchanged", version: 1 },
      runAt: new Date(Date.now() + 1_500),
      jobId: "probe-unchanged",
    };
    await expect(scheduleJob(runtime.queue, request)).resolves.toBe("SCHEDULED");
    const before = await runtime.queue.getJob("probe-unchanged");
    await expect(scheduleJob(runtime.queue, request)).resolves.toBe("UNCHANGED");
    const after = await runtime.queue.getJob("probe-unchanged");
    expect(after?.timestamp).toBe(before?.timestamp);

    await waitFor(() => runsOf("unchanged").length > 0);
    expect(runsOf("unchanged")[0]!.at).toBeGreaterThanOrEqual(request.runAt.getTime());
    await sleep(300);
    expect(runsOf("unchanged")).toHaveLength(1);
    await runtime.close();
  });

  it("cancelJob gỡ job hẹn giờ nên job không chạy; hủy lần hai thì NOT_FOUND", async () => {
    const runtime = startWorker();
    await scheduleJob(runtime.queue, {
      name: "probe",
      data: { tag: "cancel", version: 1 },
      runAt: new Date(Date.now() + 800),
      jobId: "probe-cancel",
    });
    await expect(cancelJob(runtime.queue, "probe-cancel")).resolves.toBe("CANCELLED");
    await sleep(1_500);
    expect(runsOf("cancel")).toEqual([]);
    await expect(cancelJob(runtime.queue, "probe-cancel")).resolves.toBe("NOT_FOUND");
    await runtime.close();
  });
});

describe("dừng Worker", () => {
  it("close() chờ job đang chạy xong rồi mới trả về", async () => {
    handlerDelayMs = 700;
    const runtime = startWorker();
    const request = { name: "probe", jobId: "probe-slow", runAt: new Date() };
    await scheduleJob(runtime.queue, { ...request, data: { tag: "slow", version: 1 } });
    await waitFor(() => runsOf("slow").length === 1);
    await expect(
      scheduleJob(runtime.queue, { ...request, data: { tag: "slow", version: 2 } }),
    ).resolves.toBe("RUNNING");

    await runtime.close();
    expect(finishedSlowJobs).toBe(1);
    handlerDelayMs = 0;
  });
});

describe("job không xử lý được", () => {
  it("tên job không có handler thì thất bại ngay, không thử lại", async () => {
    const runtime = startWorker();
    await runtime.queue.add("khong-co", {}, { jobId: "unknown-1", attempts: 5 });
    await expect
      .poll(() => runtime.queue.getJobState("unknown-1"), { timeout: 10_000 })
      .toBe("failed");
    const failed = await runtime.queue.getJob("unknown-1");
    expect(failed?.attemptsMade).toBe(1);
    expect(failed?.failedReason).toMatch(/Không có handler/);
    await runtime.close();
  });
});

describe("lịch quét lặp lại", () => {
  it("lượt xong và lượt lỗi đều tự gỡ, lịch vẫn chạy tiếp, lịch sử job nghiệp vụ còn nguyên", async () => {
    let polls = 0;
    const polling = defineJob({
      name: "polling",
      schema: z.strictObject({}),
      handle: () => {
        polls++;
        return polls % 2 === 0 ? Promise.reject(new Error("lượt quét lỗi")) : Promise.resolve();
      },
    });
    const runtime = createJobRuntime({
      redisUrl,
      prefix: `${prefix}-poll`,
      registry: createJobRegistry([probe, polling]),
      logger: silentLogger,
    });
    const { queue } = runtime;
    try {
      const jobId = "probe-history";
      const data = { tag: "history", version: 1 };
      await scheduleJob(queue, { name: "probe", data, runAt: new Date(), jobId });
      await waitFor(() => runsOf("history").length === 1);

      await schedulePolling(queue, "polling", 100);
      await waitFor(() => polls >= 4);
      await queue.removeJobScheduler("polling");
      // Chờ lượt đang chạy ghi xong kết quả rồi mới đếm.
      await sleep(300);

      const finished = await queue.getJobs(["completed", "failed"]);
      expect(finished.map((job) => job.id)).toEqual([jobId]);
    } finally {
      await queue.obliterate({ force: true });
      await runtime.close();
    }
  });

  it("lịch hằng ngày chạy đúng giờ Việt Nam, đặt lại khi khởi động không nhân đôi và lượt lỗi được thử lại", async () => {
    const runtime = createJobRuntime({
      redisUrl,
      prefix: `${prefix}-daily`,
      registry: createJobRegistry([probe]),
      logger: silentLogger,
    });
    const { queue } = runtime;
    try {
      await scheduleDaily(queue, "probe", "30 2 * * *");
      await scheduleDaily(queue, "probe", "30 2 * * *");
      const schedulers = await queue.getJobSchedulers();
      expect(schedulers).toHaveLength(1);
      const next = new Date(schedulers[0]?.next ?? 0);
      // 02:30 ở Việt Nam (UTC+7, không đổi giờ mùa) là 19:30 UTC hôm trước.
      expect(next.toISOString()).toMatch(/T19:30:00\.000Z$/);
      expect(next.getTime() - Date.now()).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
      const [job] = await queue.getDelayed();
      expect(job?.opts.attempts).toBe(JOB_ATTEMPTS);
    } finally {
      await queue.obliterate({ force: true });
      await runtime.close();
    }
  });
});
