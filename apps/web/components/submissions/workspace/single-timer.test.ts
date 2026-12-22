import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createInterval, createTimeout } from "./single-timer";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createTimeout", () => {
  it("đặt lịch mới thì hủy lịch cũ, chỉ chạy một lần", () => {
    const timer = createTimeout();
    const first = vi.fn();
    const second = vi.fn();

    timer.start(first, 100);
    timer.start(second, 100);
    vi.advanceTimersByTime(500);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("đặt lại lịch ngay trong lúc chạy vẫn giữ được lịch mới", () => {
    const timer = createTimeout();
    const next = vi.fn();

    timer.start(() => timer.start(next, 100), 100);
    vi.advanceTimersByTime(200);

    expect(next).toHaveBeenCalledTimes(1);
  });

  it("hủy rồi thì không chạy", () => {
    const timer = createTimeout();
    const callback = vi.fn();

    timer.start(callback, 100);
    timer.clear();
    vi.advanceTimersByTime(500);

    expect(callback).not.toHaveBeenCalled();
  });
});

describe("createInterval", () => {
  it("lặp lại cho tới khi hủy từ bên trong", () => {
    const timer = createInterval();
    let ticks = 0;

    timer.start(() => {
      ticks += 1;
      if (ticks === 3) timer.clear();
    }, 1000);
    vi.advanceTimersByTime(10_000);

    expect(ticks).toBe(3);
  });

  it("đặt lịch mới thì hủy lịch cũ", () => {
    const timer = createInterval();
    const first = vi.fn();
    const second = vi.fn();

    timer.start(first, 1000);
    timer.start(second, 1000);
    vi.advanceTimersByTime(2000);

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(2);
  });
});
