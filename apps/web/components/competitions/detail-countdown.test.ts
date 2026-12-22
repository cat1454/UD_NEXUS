// Kiểm thử bộ lập lịch đếm ngược hạn đăng ký SC-02 (T-042) bằng fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  computeNextCountdownDelayMs,
  resolveServerOffsetMs,
  startDeadlineCountdown,
} from "./detail-countdown";

const T0 = Date.parse("2026-12-20T00:00:00.000Z");

describe("computeNextCountdownDelayMs", () => {
  it("trả null khi đã hết hạn hoặc dữ liệu không hợp lệ", () => {
    expect(computeNextCountdownDelayMs(0)).toBeNull();
    expect(computeNextCountdownDelayMs(-5)).toBeNull();
    expect(computeNextCountdownDelayMs(Number.NaN)).toBeNull();
  });

  it("phút cuối (<= 60s) cập nhật mỗi 1 giây, bước cuối dừng đúng mốc hạn", () => {
    expect(computeNextCountdownDelayMs(60_000)).toBe(1000);
    expect(computeNextCountdownDelayMs(30_000)).toBe(1000);
    expect(computeNextCountdownDelayMs(1_000)).toBe(1000);
    expect(computeNextCountdownDelayMs(400)).toBe(400);
  });

  it("ngoài phút cuối dừng đúng mốc 60s và mốc cảnh báo 72 giờ", () => {
    // Còn 61s -> lần cập nhật kế tiếp khi còn đúng 60s (bắt đầu khẩn cấp).
    expect(computeNextCountdownDelayMs(61_000)).toBe(1000);
    // Đúng 259_200s: bước kế tiếp phải rơi vào 259_199s (bật cảnh báo), không nhảy sớm/muộn.
    expect(computeNextCountdownDelayMs(259_200_000)).toBe(1000);
    // Giữa phút: dừng ở ranh giới phút kế tiếp.
    expect(computeNextCountdownDelayMs(150_000)).toBe(31_000);
  });
});

describe("startDeadlineCountdown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("đếm từng giây trong phút cuối tới 0s mà không cần thao tác thêm", () => {
    const ticks: number[] = [];
    startDeadlineCountdown({
      deadlineMs: T0 + 63_000,
      serverOffsetMs: 0,
      onTick: (s) => ticks.push(s),
    });

    vi.advanceTimersByTime(63_000);
    // Mốc 60s rồi từng giây 59 -> 0.
    expect(ticks[0]).toBe(60);
    expect(ticks.slice(1, 4)).toEqual([59, 58, 57]);
    expect(ticks.at(-1)).toBe(0);
    expect(ticks.filter((s) => s === 0)).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("đúng 259_200s chưa cảnh báo; qua 1 giây là 259_199s", () => {
    const ticks: number[] = [];
    startDeadlineCountdown({
      deadlineMs: T0 + 259_200_000,
      serverOffsetMs: 0,
      onTick: (s) => ticks.push(s),
    });
    vi.advanceTimersByTime(1000);
    expect(ticks).toEqual([259_199]);
  });

  it("dùng độ lệch cố định, không gọi mạng và dừng hẳn sau khi hủy", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const ticks: number[] = [];
    // Đồng hồ máy khách chậm 10 giây so với máy chủ: máy chủ đã ở T0 + 10s.
    const stop = startDeadlineCountdown({
      deadlineMs: T0 + 72_000,
      serverOffsetMs: 10_000,
      onTick: (s) => ticks.push(s),
    });
    vi.advanceTimersByTime(2000);
    expect(ticks.at(-1)).toBe(60);
    stop();
    const count = ticks.length;
    vi.advanceTimersByTime(120_000);
    expect(ticks).toHaveLength(count);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("resolveServerOffsetMs", () => {
  it("tính độ lệch từ header Date và trả 0 khi thiếu hoặc sai định dạng", () => {
    const header = new Date(T0 + 5000).toUTCString();
    expect(resolveServerOffsetMs(header, T0)).toBe(5000);
    expect(resolveServerOffsetMs(null, T0)).toBe(0);
    expect(resolveServerOffsetMs("không phải ngày", T0)).toBe(0);
  });
});
