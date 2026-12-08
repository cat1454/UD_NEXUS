import { describe, expect, it } from "vitest";

import { ConfigError, readOrigin, readPort } from "./env";

describe("readPort", () => {
  it("trả về giá trị mặc định khi biến không được đặt", () => {
    expect(readPort({}, "REALTIME_PORT", 4001)).toBe(4001);
  });

  it("trả về giá trị mặc định khi biến rỗng hoặc chỉ có khoảng trắng", () => {
    expect(readPort({ REALTIME_PORT: "  " }, "REALTIME_PORT", 4001)).toBe(4001);
  });

  it("đọc số cổng hợp lệ và bỏ khoảng trắng hai đầu", () => {
    expect(readPort({ REALTIME_PORT: " 5001 " }, "REALTIME_PORT", 4001)).toBe(5001);
  });

  it("chấp nhận hai biên 1 và 65535", () => {
    expect(readPort({ P: "1" }, "P", 4001)).toBe(1);
    expect(readPort({ P: "65535" }, "P", 4001)).toBe(65_535);
  });

  it.each(["0", "65536", "-1", "abc", "40.5", "4e3", "0x10"])(
    "ném ConfigError kèm hướng dẫn khi giá trị là %s",
    (value) => {
      const error = captureError(() => readPort({ P: value }, "P", 4001));

      expect(error).toBeInstanceOf(ConfigError);
      expect(error.message).toContain(`P="${value}"`);
      expect(error.hint).toContain("1 đến 65535");
    },
  );
});

describe("readOrigin", () => {
  const DEV = "http://localhost:3000";

  it("dùng giá trị dev khi biến không đặt và không phải production", () => {
    expect(readOrigin({}, "WEB_ORIGIN", DEV)).toBe(DEV);
    expect(readOrigin({ NODE_ENV: "development", WEB_ORIGIN: " " }, "WEB_ORIGIN", DEV)).toBe(DEV);
  });

  it("bắt buộc đặt biến khi chạy production", () => {
    const error = captureError(() => readOrigin({ NODE_ENV: "production" }, "WEB_ORIGIN", DEV));

    expect(error.message).toContain("production");
    expect(error.hint).toContain("WEB_ORIGIN");
  });

  it.each([
    ["https://nexus.udn.vn", "https://nexus.udn.vn"],
    ["http://localhost:3000", "http://localhost:3000"],
    ["HTTPS://Nexus.UDN.vn:443", "https://nexus.udn.vn"],
  ])("chuẩn hóa origin hợp lệ %s", (value, expected) => {
    expect(readOrigin({ WEB_ORIGIN: value }, "WEB_ORIGIN", DEV)).toBe(expected);
  });

  it.each([
    "*",
    "nexus.udn.vn",
    "ftp://nexus.udn.vn",
    "https://nexus.udn.vn/",
    "https://nexus.udn.vn/app",
    "https://nexus.udn.vn?x=1",
    "https://user:pass@nexus.udn.vn",
    "https://a.vn,https://b.vn",
  ])("ném ConfigError khi giá trị là %s", (value) => {
    const error = captureError(() => readOrigin({ WEB_ORIGIN: value }, "WEB_ORIGIN", DEV));

    expect(error.hint).toContain("http(s)://");
  });
});

function captureError(run: () => unknown): ConfigError {
  try {
    run();
  } catch (error) {
    if (error instanceof ConfigError) return error;
    throw error;
  }
  throw new Error("Mong đợi ConfigError nhưng hàm không ném lỗi.");
}
