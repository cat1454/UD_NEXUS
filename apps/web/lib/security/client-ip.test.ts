import { ConfigError } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { readClientIpSource, resolveClientIp } from "./client-ip";

const headers = (init: Record<string, string>) => new Headers(init);

describe("readClientIpSource", () => {
  it("mặc định là direct khi chưa đặt biến", () => {
    expect(readClientIpSource({})).toEqual({ kind: "direct" });
  });

  it("nhận cloudflare không phân biệt hoa thường", () => {
    expect(readClientIpSource({ CLIENT_IP_SOURCE: " Cloudflare " })).toEqual({
      kind: "cloudflare",
    });
  });

  it.each([
    ["mặc định", {}],
    ["localhost", { WEB_ORIGIN: "http://localhost:3000" }],
    ["127.0.0.1", { CLIENT_IP_SOURCE: "direct", WEB_ORIGIN: "http://127.0.0.1:3100" }],
    ["[::1]", { CLIENT_IP_SOURCE: "direct", WEB_ORIGIN: "http://[::1]:3000" }],
  ])("direct dùng được khi WEB_ORIGIN cục bộ (%s)", (_label, env) => {
    expect(readClientIpSource(env)).toEqual({ kind: "direct" });
  });

  it.each([
    ["chưa đặt CLIENT_IP_SOURCE", { WEB_ORIGIN: "https://staging.example.vn" }],
    ["đặt direct", { CLIENT_IP_SOURCE: "direct", WEB_ORIGIN: "https://nexus.udn.vn" }],
  ])(
    "từ chối direct khi WEB_ORIGIN công khai (%s) vì X-Forwarded-For client tự gửi giả được IP",
    (_label, env) => {
      expect(() => readClientIpSource(env)).toThrow(ConfigError);
      expect(() => readClientIpSource(env)).toThrow(/direct chỉ dùng khi WEB_ORIGIN là localhost/);
    },
  );

  it("WEB_ORIGIN công khai vẫn dùng được cloudflare", () => {
    expect(
      readClientIpSource({
        CLIENT_IP_SOURCE: "cloudflare",
        WEB_ORIGIN: "https://staging.example.vn",
      }),
    ).toEqual({ kind: "cloudflare" });
  });

  it("từ chối giá trị lạ", () => {
    expect(() => readClientIpSource({ CLIENT_IP_SOURCE: "xff" })).toThrow(ConfigError);
  });

  it("forwarded bắt buộc có TRUSTED_PROXY_IPS", () => {
    expect(() => readClientIpSource({ CLIENT_IP_SOURCE: "forwarded" })).toThrow(
      /TRUSTED_PROXY_IPS/,
    );
  });

  it.each([
    "10.0.0.300",
    "10.0.0.0/33",
    "proxy.local",
    "::1/129",
    // Number("") là 0: mục thiếu số sau dấu / không được thành /0 (tin mọi IPv4).
    "10.0.0.0/",
    "10.0.0.0/8/9",
    "10.0.0.0/ 8",
    "10.0.0.0/0x8",
  ])("từ chối mục proxy sai %s", (entry) => {
    expect(() =>
      readClientIpSource({ CLIENT_IP_SOURCE: "forwarded", TRUSTED_PROXY_IPS: entry }),
    ).toThrow(ConfigError);
  });
});

describe("resolveClientIp", () => {
  it("cloudflare đọc CF-Connecting-IP, bỏ qua X-Forwarded-For client gửi", () => {
    const source = readClientIpSource({ CLIENT_IP_SOURCE: "cloudflare" });
    const result = resolveClientIp(
      headers({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4" }),
      source,
    );
    expect(result).toBe("203.0.113.7");
  });

  it("cloudflare trả null khi thiếu header", () => {
    const source = readClientIpSource({ CLIENT_IP_SOURCE: "cloudflare" });
    expect(resolveClientIp(headers({ "x-forwarded-for": "1.2.3.4" }), source)).toBeNull();
  });

  it("direct lấy hop cuối và bỏ tiền tố IPv4-mapped", () => {
    const source = readClientIpSource({});
    expect(
      resolveClientIp(headers({ "x-forwarded-for": "9.9.9.9, ::ffff:172.18.0.1" }), source),
    ).toBe("172.18.0.1");
  });

  it("forwarded bỏ các hop tin cậy từ cuối, không tin phần tử đầu do client giả", () => {
    const source = readClientIpSource({
      CLIENT_IP_SOURCE: "forwarded",
      TRUSTED_PROXY_IPS: "10.0.0.5, 172.16.0.0/12",
    });
    const result = resolveClientIp(
      headers({ "x-forwarded-for": "6.6.6.6, 198.51.100.20, 172.18.0.2, 10.0.0.5" }),
      source,
    );
    expect(result).toBe("198.51.100.20");
  });

  it("forwarded dừng ở hop sai định dạng thay vì đọc tiếp phần client gửi", () => {
    const source = readClientIpSource({
      CLIENT_IP_SOURCE: "forwarded",
      TRUSTED_PROXY_IPS: "10.0.0.5",
    });
    expect(
      resolveClientIp(headers({ "x-forwarded-for": "6.6.6.6, unknown, 10.0.0.5" }), source),
    ).toBeNull();
  });

  it("forwarded trả null khi mọi hop đều là proxy tin cậy", () => {
    const source = readClientIpSource({
      CLIENT_IP_SOURCE: "forwarded",
      TRUSTED_PROXY_IPS: "10.0.0.0/8",
    });
    expect(
      resolveClientIp(headers({ "x-forwarded-for": "10.0.0.9, 10.0.0.5" }), source),
    ).toBeNull();
  });
});
