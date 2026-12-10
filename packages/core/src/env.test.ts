import { describe, expect, it } from "vitest";

import { ConfigError, describeListenError, readOrigin, readPort, readRedisUrl } from "./env";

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
    "https://example.org/a/..",
    "https://example.org?",
    "https://example.org#",
    "https://",
    "https://nexus.udn.vn:99999",
    "https://nexus udn.vn",
  ])("ném ConfigError khi giá trị là %s", (value) => {
    const error = captureError(() => readOrigin({ WEB_ORIGIN: value }, "WEB_ORIGIN", DEV));

    expect(error.hint).toContain("http(s)://");
  });

  it("không đưa giá trị (có thể chứa mật khẩu) vào thông báo lỗi", () => {
    const secretUrls = [
      "https://admin:S3cret-pw@nexus.udn.vn",
      "https://admin:S3cret-pw@nexus.udn.vn/path",
      "ftp://admin:S3cret-pw@nexus.udn.vn",
    ];

    for (const value of secretUrls) {
      const error = captureError(() => readOrigin({ WEB_ORIGIN: value }, "WEB_ORIGIN", DEV));
      const printed = `${error.message}
${error.hint}
${String(error.stack)}`;

      expect(printed).not.toContain("S3cret-pw");
      expect(printed).not.toContain("admin");
      expect(error.message).toContain("WEB_ORIGIN");
    }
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

describe("describeListenError", () => {
  it("hướng dẫn đổi biến cổng khi cổng đang bận", () => {
    const error = describeListenError({ code: "EADDRINUSE" }, "WORKER_HEALTH_PORT", 4002);

    expect(error).toBeInstanceOf(ConfigError);
    expect(error?.message).toContain("4002");
    expect(error?.hint).toContain("WORKER_HEALTH_PORT");
  });

  it("hướng dẫn khi không có quyền mở cổng", () => {
    expect(describeListenError({ code: "EACCES" }, "REALTIME_PORT", 80)?.hint).toContain(
      "REALTIME_PORT",
    );
  });

  it("trả về undefined với lỗi khác để giữ nguyên lỗi gốc", () => {
    expect(describeListenError({ code: "ECONNRESET" }, "REALTIME_PORT", 4001)).toBeUndefined();
    expect(describeListenError({}, "REALTIME_PORT", 4001)).toBeUndefined();
  });
});

describe("readRedisUrl", () => {
  it.each([
    ["cục bộ", "redis://localhost:6379"],
    ["Docker Compose", "redis://redis:6379"],
    ["có mật khẩu và số db", "redis://:matkhau@10.0.0.5:6380/2"],
    ["TLS", "rediss://user:pw@cache.example.com:6380"],
  ])("nhận URL %s", (_name, url) => {
    expect(readRedisUrl({ REDIS_URL: url })).toBe(url);
  });

  it("bỏ khoảng trắng hai đầu", () => {
    expect(readRedisUrl({ REDIS_URL: "  redis://localhost:6379 \n" })).toBe(
      "redis://localhost:6379",
    );
  });

  it.each([
    ["thiếu biến", undefined],
    ["chuỗi rỗng", ""],
    ["chỉ khoảng trắng", "   "],
    ["không phải URL", "localhost:6379"],
    ["sai giao thức", "http://localhost:6379"],
    ["thiếu tên máy", "redis://"],
  ])("từ chối %s bằng ConfigError có hướng dẫn", (_name, value) => {
    const read = () => readRedisUrl({ REDIS_URL: value });
    expect(read).toThrow(ConfigError);
    try {
      read();
    } catch (error) {
      expect((error as ConfigError).hint).toMatch(/redis:\/\//);
    }
  });

  it("không in mật khẩu trong thông báo lỗi", () => {
    try {
      readRedisUrl({ REDIS_URL: "http://user:bimat123@host:6379" });
      expect.unreachable();
    } catch (error) {
      expect((error as ConfigError).message).not.toContain("bimat123");
      expect((error as ConfigError).hint).not.toContain("bimat123");
    }
  });
});
