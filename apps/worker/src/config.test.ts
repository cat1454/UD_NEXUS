import { ConfigError } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { readDatabaseUrl, readRedisUrl } from "./config";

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

describe("readDatabaseUrl", () => {
  it("trả URL đã bỏ khoảng trắng", () => {
    expect(readDatabaseUrl({ DATABASE_URL: " postgresql://u:p@db:5432/x " })).toBe(
      "postgresql://u:p@db:5432/x",
    );
  });

  it.each([
    ["thiếu biến", {}],
    ["chuỗi rỗng", { DATABASE_URL: "   " }],
  ])("%s thì báo ConfigError kèm cách khắc phục", (_name, env) => {
    expect(() => readDatabaseUrl(env)).toThrow(ConfigError);
  });
});
