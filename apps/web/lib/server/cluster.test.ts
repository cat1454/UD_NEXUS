import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_PROCESSES,
  MIN_UPTIME_MS,
  RESPAWN_DELAY_MS,
  readProcessCount,
  superviseProcesses,
} from "../../cluster.mjs";

type Supervised = Parameters<typeof superviseProcesses>[0];

function setup(count: number) {
  const events = new EventEmitter();
  const host = Object.assign(new EventEmitter(), { exit: vi.fn() });
  const workers: { id: number; process: { kill: ReturnType<typeof vi.fn> } }[] = [];
  const fork = vi.fn(() => {
    const worker = { id: workers.length + 1, process: { kill: vi.fn() } };
    workers.push(worker);
    return worker;
  });
  const cluster = Object.assign(events, { fork, SCHED_RR: 2, schedulingPolicy: 1 });
  superviseProcesses(cluster as unknown as Supervised, count, {
    host,
    log: vi.fn(),
    now: () => Date.now(),
  });
  const exit = (index: number, code: number, signal: string | null = null) =>
    events.emit("exit", workers[index], code, signal);
  return { cluster, host, workers, fork, exit };
}

describe("readProcessCount", () => {
  it.each([
    [undefined, 1],
    ["", 1],
    [" 3 ", 3],
    [String(MAX_PROCESSES), MAX_PROCESSES],
  ])("đọc %j thành %i", (value, expected) => {
    expect(readProcessCount(value)).toBe(expected);
  });

  it.each(["0", "-1", "1.5", "hai", String(MAX_PROCESSES + 1)])("từ chối %j", (value) => {
    expect(() => readProcessCount(value)).toThrow("WEB_PROCESSES");
  });
});

describe("superviseProcesses", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("mở đủ tiến trình và chia kết nối lần lượt", () => {
    const { cluster, fork } = setup(3);
    expect(fork).toHaveBeenCalledTimes(3);
    expect(cluster.schedulingPolicy).toBe(cluster.SCHED_RR);
  });

  it("mở lại tiến trình chết giữa chừng, không đụng các tiến trình khác", () => {
    const { fork, exit, host, workers } = setup(2);
    vi.advanceTimersByTime(MIN_UPTIME_MS);
    exit(0, 1);
    expect(fork).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(RESPAWN_DELAY_MS);
    expect(fork).toHaveBeenCalledTimes(3);
    expect(workers[1]!.process.kill).not.toHaveBeenCalled();
    expect(host.exit).not.toHaveBeenCalled();
  });

  it("dừng hẳn với mã lỗi khi tiến trình chết ngay lúc khởi động", () => {
    const { fork, exit, host, workers } = setup(2);
    exit(0, 1);
    expect(workers[1]!.process.kill).toHaveBeenCalledWith("SIGTERM");
    exit(1, 143);
    vi.advanceTimersByTime(RESPAWN_DELAY_MS);
    expect(host.exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(fork).toHaveBeenCalledTimes(2);
  });

  it("chuyển SIGTERM cho mọi tiến trình, chờ tất cả dừng rồi thoát mã 0", () => {
    const { exit, host, workers } = setup(2);
    host.emit("SIGTERM");
    for (const worker of workers) expect(worker.process.kill).toHaveBeenCalledWith("SIGTERM");
    exit(0, 143);
    expect(host.exit).not.toHaveBeenCalled();
    exit(1, 143);
    expect(host.exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it("không mở lại tiến trình khi đang dừng", () => {
    const { exit, fork, host } = setup(2);
    vi.advanceTimersByTime(MIN_UPTIME_MS);
    exit(0, 1);
    host.emit("SIGTERM");
    exit(1, 143);
    vi.advanceTimersByTime(RESPAWN_DELAY_MS);
    expect(fork).toHaveBeenCalledTimes(2);
    expect(host.exit).toHaveBeenCalledExactlyOnceWith(0);
  });
});
