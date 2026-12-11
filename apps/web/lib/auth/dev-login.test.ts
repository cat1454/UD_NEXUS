// Nhánh chặn của đăng nhập giả lập (T-014), không cần CSDL: testDeps() ném lỗi nếu handler chạm CSDL.
import type { ErrorBody } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { readAuthConfig } from "./config";
import { createDevLoginHandler, createListDevAccountsHandler, isLocalRequest } from "./dev-login";
import { devLoginEndpoint, listDevAccountsEndpoint } from "./endpoints";
import { TEST_CONFIG, TEST_ORIGIN, testDeps } from "./testing/deps";

const disabled = testDeps({ config: () => ({ ...TEST_CONFIG, isDevLoginEnabled: false }) });

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${TEST_ORIGIN}/api/v1/auth/dev-login`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function errorCode(response: Response) {
  return ((await response.json()) as ErrorBody).errorCode;
}

describe("readAuthConfig: isDevLoginEnabled", () => {
  it.each([
    ["NODE_ENV development", { NODE_ENV: "development" }, true],
    ["NODE_ENV test", { NODE_ENV: "test" }, true],
    [
      "development nhưng WEB_ORIGIN là tên miền thật",
      { NODE_ENV: "development", WEB_ORIGIN: "https://staging.danangtoiiu.live" },
      false,
    ],
    ["NODE_ENV production", { NODE_ENV: "production", WEB_ORIGIN: "http://localhost:3000" }, false],
    [
      "production, DEV_LOGIN_ENABLED=true, WEB_ORIGIN localhost (CI, Compose)",
      { NODE_ENV: "production", WEB_ORIGIN: "http://localhost:3000", DEV_LOGIN_ENABLED: "true" },
      true,
    ],
    [
      "production, DEV_LOGIN_ENABLED=true, WEB_ORIGIN 127.0.0.1",
      { NODE_ENV: "production", WEB_ORIGIN: "http://127.0.0.1:3100", DEV_LOGIN_ENABLED: "true" },
      true,
    ],
    [
      "staging đặt nhầm DEV_LOGIN_ENABLED=true",
      {
        NODE_ENV: "production",
        WEB_ORIGIN: "https://staging.danangtoiiu.live",
        DEV_LOGIN_ENABLED: "true",
      },
      false,
    ],
    [
      "production, DEV_LOGIN_ENABLED=1 (chỉ nhận true)",
      { NODE_ENV: "production", WEB_ORIGIN: "http://localhost:3000", DEV_LOGIN_ENABLED: "1" },
      false,
    ],
  ])("%s → %s", (_case, env, expected) => {
    expect(readAuthConfig(env).isDevLoginEnabled).toBe(expected);
  });
});

describe("đăng nhập giả lập đang tắt (production, staging)", () => {
  it("GET trả 404 NOT_FOUND như đường dẫn không tồn tại", async () => {
    const response = await apiRoute(
      listDevAccountsEndpoint,
      createListDevAccountsHandler(disabled),
    )(new Request(`${TEST_ORIGIN}/api/v1/auth/dev-login`));

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("NOT_FOUND");
  });

  it("POST trả 404 và không đặt cookie phiên", async () => {
    const response = await apiRoute(
      devLoginEndpoint,
      createDevLoginHandler(disabled),
    )(post({ account: "admin" }, { origin: TEST_ORIGIN }));

    expect(response.status).toBe(404);
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

describe("POST /api/v1/auth/dev-login: kiểm đầu vào", () => {
  const route = apiRoute(devLoginEndpoint, createDevLoginHandler(testDeps()));

  it("header Origin của trang khác trả 403 FORBIDDEN (chống login CSRF)", async () => {
    const response = await route(
      post({ account: "admin" }, { origin: "https://evil.example.com" }),
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("FORBIDDEN");
  });

  it.each([
    ["khóa có ký tự lạ", { account: "seed:admin" }],
    ["khóa chữ hoa", { account: "Admin" }],
    ["thiếu khóa", {}],
  ])("%s trả 400 VALIDATION_ERROR", async (_case, body) => {
    const response = await route(post(body, { origin: TEST_ORIGIN }));

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("VALIDATION_ERROR");
  });
});

describe("isLocalRequest: chỉ nhận request gửi thẳng từ máy cục bộ hoặc mạng Docker", () => {
  const url = `${TEST_ORIGIN}/api/v1/auth/dev-login`;

  it.each([
    ["không có header proxy (test đơn vị)", {}],
    ["Next tự đặt X-Forwarded-For là địa chỉ loopback", { "x-forwarded-for": "127.0.0.1" }],
    ["loopback IPv6", { "x-forwarded-for": "::1" }],
    ["loopback IPv4 dạng IPv6", { "x-forwarded-for": "::ffff:127.0.0.1" }],
    ["cổng Docker map từ máy chủ (gateway mạng bridge)", { "x-forwarded-for": "172.18.0.1" }],
    ["Docker Desktop", { "x-forwarded-for": "192.168.65.1", host: "localhost:3000" }],
    ["Host 127.0.0.1 (Playwright)", { host: "127.0.0.1:3100" }],
    ["Host [::1]", { host: "[::1]:3000" }],
  ])("%s → cho phép", (_case, headers) => {
    expect(isLocalRequest(new Headers(headers), url)).toBe(true);
  });

  it.each([
    ["IP công khai do proxy thêm vào", { "x-forwarded-for": "203.0.113.5" }],
    ["chuỗi proxy có IP công khai", { "x-forwarded-for": "10.0.0.2, 203.0.113.5" }],
    ["X-Forwarded-For không phải IP", { "x-forwarded-for": "unknown" }],
    ["X-Real-IP công khai", { "x-real-ip": "198.51.100.7" }],
    ["qua Cloudflare", { "cf-connecting-ip": "127.0.0.1" }],
    ["header Forwarded chuẩn", { forwarded: "for=127.0.0.1" }],
    ["Host là tên miền thật", { host: "nexus.udn.vn" }],
    [
      "X-Forwarded-Host là tên miền thật",
      { "x-forwarded-host": "nexus.udn.vn", host: "localhost:3000" },
    ],
  ])("%s → chặn", (_case, headers) => {
    expect(isLocalRequest(new Headers(headers), url)).toBe(false);
  });
});

describe("đăng nhập giả lập đang bật nhưng request đi qua proxy công khai", () => {
  const publicHeaders = { "x-forwarded-for": "203.0.113.5", host: "localhost:3000" };

  it("GET trả 404, không lộ danh sách tài khoản mẫu", async () => {
    const response = await apiRoute(
      listDevAccountsEndpoint,
      createListDevAccountsHandler(testDeps()),
    )(new Request(`${TEST_ORIGIN}/api/v1/auth/dev-login`, { headers: publicHeaders }));

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("NOT_FOUND");
  });

  it("POST trả 404 và không đặt cookie phiên, dù thiếu header Origin", async () => {
    const response = await apiRoute(
      devLoginEndpoint,
      createDevLoginHandler(testDeps()),
    )(post({ account: "admin" }, publicHeaders));

    expect(response.status).toBe(404);
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});
