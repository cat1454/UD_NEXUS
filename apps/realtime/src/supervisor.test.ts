import { EventEmitter } from "node:events";
import type { Worker } from "node:cluster";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RESPAWN_DELAY_MS, WORKER_LISTENING, superviseProcesses } from "./supervisor";

function setUp(count = 2) {
  const events = new EventEmitter();
  const workers: Worker[] = [];
  const kills: ReturnType<typeof vi.fn>[] = [];
  const cluster = Object.assign(events, {
    SCHED_RR: 2,
    schedulingPolicy: 1,
    fork: vi.fn(() => {
      const kill = vi.fn();
      kills.push(kill);
      const worker = { id: workers.length + 1, process: { kill } };
      workers.push(worker as unknown as Worker);
      return worker as unknown as Worker;
    }),
  });
  const signals = new EventEmitter();
  const exit = vi.fn();
  const log = { info: vi.fn(), error: vi.fn() };
  superviseProcesses(cluster as unknown as Parameters<typeof superviseProcesses>[0], count, log, {
    on: (signal, handler) => signals.on(signal, handler),
    exit,
  });
  return { cluster, events, workers, kills, signals, exit };
}

describe("superviseProcesses", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("mở đủ số tiến trình và chia kết nối lần lượt", () => {
    const { cluster } = setUp(3);

    expect(cluster.fork).toHaveBeenCalledTimes(3);
    expect(cluster.schedulingPolicy).toBe(cluster.SCHED_RR);
  });

  it("mở lại tiến trình đang phục vụ mà chết, tiến trình khác không bị ảnh hưởng", () => {
    const { cluster, events, workers, kills, exit } = setUp();
    events.emit("message", workers[0], WORKER_LISTENING);
    events.emit("message", workers[1], WORKER_LISTENING);

    events.emit("exit", workers[0], 1, null);
    expect(cluster.fork).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(RESPAWN_DELAY_MS);

    expect(cluster.fork).toHaveBeenCalledTimes(3);
    expect(kills[1]).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });

  it("dừng hẳn với mã lỗi khi tiến trình hỏng trước lúc nghe cổng", () => {
    const { cluster, events, workers, kills, exit } = setUp();

    events.emit("exit", workers[0], 1, null);
    expect(kills[1]).toHaveBeenCalledWith("SIGTERM");
    events.emit("exit", workers[1], 0, null);
    vi.advanceTimersByTime(RESPAWN_DELAY_MS);

    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(cluster.fork).toHaveBeenCalledTimes(2);
  });

  it("SIGTERM: báo mọi tiến trình, chờ dừng hết rồi mới thoát và không mở lại", () => {
    const { cluster, events, workers, kills, signals, exit } = setUp();
    workers.forEach((worker) => events.emit("message", worker, WORKER_LISTENING));

    signals.emit("SIGTERM");
    signals.emit("SIGTERM");
    for (const kill of kills) expect(kill).toHaveBeenCalledOnce();
    events.emit("exit", workers[0], 0, null);
    expect(exit).not.toHaveBeenCalled();
    events.emit("exit", workers[1], 0, null);
    vi.advanceTimersByTime(RESPAWN_DELAY_MS);

    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
    expect(cluster.fork).toHaveBeenCalledTimes(2);
  });
});
