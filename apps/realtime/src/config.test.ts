import { ConfigError } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { DEFAULT_DB_POOL_MAX, DEFAULT_PROCESSES, readDbPoolMax, readProcessCount } from "./config";

describe("readDbPoolMax (T-124)", () => {
  it.each([undefined, "", "  "])("không đặt (%j) thì dùng mặc định", (value) => {
    expect(readDbPoolMax({ REALTIME_DB_POOL_MAX: value })).toBe(DEFAULT_DB_POOL_MAX);
  });

  it("đọc số nguyên trong khoảng 1–100", () => {
    expect(readDbPoolMax({ REALTIME_DB_POOL_MAX: " 1 " })).toBe(1);
    expect(readDbPoolMax({ REALTIME_DB_POOL_MAX: "100" })).toBe(100);
  });

  it.each(["0", "101", "-5", "2.5", "abc"])("từ chối %j", (value) => {
    expect(() => readDbPoolMax({ REALTIME_DB_POOL_MAX: value })).toThrow(ConfigError);
  });
});

describe("readProcessCount", () => {
  it.each([undefined, "", "  "])("không đặt (%j) thì chạy một tiến trình", (value) => {
    expect(readProcessCount({ REALTIME_PROCESSES: value })).toBe(DEFAULT_PROCESSES);
  });

  it("đọc số tiến trình trong khoảng 1–16", () => {
    expect(readProcessCount({ REALTIME_PROCESSES: "4" })).toBe(4);
    expect(readProcessCount({ REALTIME_PROCESSES: "16" })).toBe(16);
  });

  it.each(["0", "17", "-1", "1.5", "auto"])("từ chối %j", (value) => {
    expect(() => readProcessCount({ REALTIME_PROCESSES: value })).toThrow(ConfigError);
  });
});
