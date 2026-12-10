// Nhánh chặn của đăng nhập giả lập (T-014), không cần CSDL: testDeps() ném lỗi nếu handler chạm CSDL.
import type { ErrorBody } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { readAuthConfig } from "./config";
import { createDevLoginHandler, createListDevAccountsHandler } from "./dev-login";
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
