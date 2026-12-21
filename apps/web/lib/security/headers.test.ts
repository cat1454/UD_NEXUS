import { describe, expect, it } from "vitest";

import { buildSecurityHeaders } from "./headers";

function connect(realtimeUrl?: string, isDev = false) {
  return buildSecurityHeaders({ isDev, realtimeUrl })
    .flatMap((rule) => rule.headers)
    .find((header) => header.value.includes("connect-src"))
    ?.value.split("; ")
    .find((part) => part.startsWith("connect-src"));
}

describe("CSP Realtime", () => {
  it("giữ cùng nguồn khi production dùng proxy", () => {
    expect(connect()).toBe("connect-src 'self'");
    expect(connect(undefined, true)).toContain("ws://localhost:4001");
  });

  it.each([
    ["http://127.0.0.1:56484", "ws://127.0.0.1:56484"],
    ["https://chat.example.org/", "wss://chat.example.org"],
  ])("chỉ thêm WebSocket cho %s", (origin, socket) => {
    expect(connect(origin)).toBe("connect-src 'self' " + socket);
  });

  it.each([
    "https://*.example.org",
    "https://user@example.org",
    "ftp://example.org",
    "https://foo;bar",
  ])("từ chối origin không hợp lệ %s", (value) => expect(() => connect(value)).toThrow());
});
