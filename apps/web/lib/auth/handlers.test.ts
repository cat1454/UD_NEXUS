// Nhánh lỗi của API-01, API-02 không cần CSDL. Luồng thành công có CSDL nằm ở handlers.integration.test.ts.
import type { ErrorBody } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { oidcCallbackEndpoint, oidcStartEndpoint } from "./endpoints";
import {
  createOidcCallbackHandler,
  createOidcStartHandler,
  resolvePostLoginTarget,
} from "./handlers";
import { OidcCheckFailedError } from "./oidc-provider";
import {
  OIDC_TRANSACTION_COOKIE,
  decodeOidcTransaction,
  encodeOidcTransaction,
  oidcTransactionKey,
} from "./oidc-transaction";
import {
  TEST_CHECKS,
  TEST_NOW,
  TEST_ORIGIN,
  TEST_TRANSACTION_KEY,
  createFakeProvider,
  testDeps,
} from "./testing/deps";

const GOOGLE_IDENTITY = {
  subject: "sub-1",
  email: "sv.a@vku.udn.vn",
  emailVerified: true,
  name: "Nguyễn Văn A",
};

function context(provider: string) {
  return { params: Promise.resolve({ provider }) };
}

function setCookies(response: Response): string[] {
  return response.headers.getSetCookie();
}

function transactionCookie(
  overrides: Partial<{ state: string; returnTo: string; startedAt: number }> = {},
  key = TEST_TRANSACTION_KEY,
) {
  const value = encodeOidcTransaction(
    {
      ...TEST_CHECKS,
      provider: "google",
      returnTo: "/competitions",
      startedAt: TEST_NOW.getTime(),
      ...overrides,
    },
    key,
  );
  return `${OIDC_TRANSACTION_COOKIE}=${value}`;
}

function callbackRequest(query: string, cookie?: string) {
  return new Request(`${TEST_ORIGIN}/api/v1/auth/oidc/google/callback?${query}`, {
    headers: cookie === undefined ? {} : { cookie },
  });
}

async function errorCode(response: Response): Promise<string> {
  return ((await response.json()) as ErrorBody).errorCode;
}

describe("GET /api/v1/auth/oidc/{provider}/start (API-01)", () => {
  it("chuyển 302 tới Google và đặt cookie ud_oidc HttpOnly giữ state, nonce, verifier, returnTo", async () => {
    const fake = createFakeProvider(GOOGLE_IDENTITY);
    const start = apiRoute(
      oidcStartEndpoint,
      createOidcStartHandler(testDeps({ provider: () => fake.provider })),
    );

    const response = await start(
      new Request(`${TEST_ORIGIN}/api/v1/auth/oidc/google/start?returnTo=/teams%3Ftab=1`),
      context("google"),
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth?state=fake",
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    const [cookie] = setCookies(response);
    expect(cookie).toMatch(
      /^ud_oidc=[\w-]+\.[\w-]+; Path=\/api\/v1\/auth\/oidc; Max-Age=600; HttpOnly; SameSite=Lax$/,
    );

    const value = cookie?.split(";")[0]?.split("=")[1];
    expect(decodeOidcTransaction(value, TEST_NOW, TEST_TRANSACTION_KEY)).toEqual({
      ...TEST_CHECKS,
      provider: "google",
      returnTo: "/teams?tab=1",
      startedAt: TEST_NOW.getTime(),
    });
  });

  it("returnTo trỏ ra ngoài bị thay bằng / (chống Open Redirect)", async () => {
    const fake = createFakeProvider(GOOGLE_IDENTITY);
    const start = apiRoute(
      oidcStartEndpoint,
      createOidcStartHandler(testDeps({ provider: () => fake.provider })),
    );

    const response = await start(
      new Request(`${TEST_ORIGIN}/api/v1/auth/oidc/google/start?returnTo=//evil.example`),
      context("google"),
    );
    const value = setCookies(response)[0]?.split(";")[0]?.split("=")[1];

    expect(decodeOidcTransaction(value, TEST_NOW, TEST_TRANSACTION_KEY)?.returnTo).toBe("/");
  });

  it("nhà cung cấp chưa hỗ trợ trả 400 VALIDATION_ERROR", async () => {
    const start = apiRoute(oidcStartEndpoint, createOidcStartHandler(testDeps()));

    const response = await start(
      new Request(`${TEST_ORIGIN}/api/v1/auth/oidc/microsoft/start`),
      context("microsoft"),
    );

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("VALIDATION_ERROR");
  });

  it("chưa cấu hình OAuth client trả 503 SERVICE_NOT_READY", async () => {
    const start = apiRoute(oidcStartEndpoint, createOidcStartHandler(testDeps()));

    const response = await start(
      new Request(`${TEST_ORIGIN}/api/v1/auth/oidc/google/start`),
      context("google"),
    );

    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe("SERVICE_NOT_READY");
  });
});

describe("GET /api/v1/auth/oidc/{provider}/callback (API-02), nhánh lỗi", () => {
  function callbackRoute(fake = createFakeProvider(GOOGLE_IDENTITY)) {
    return apiRoute(
      oidcCallbackEndpoint,
      createOidcCallbackHandler(testDeps({ provider: () => fake.provider })),
    );
  }

  it.each([
    ["thiếu cookie ud_oidc", undefined],
    ["state khác cookie", transactionCookie({ state: "x".repeat(43) })],
    ["cookie quá 10 phút", transactionCookie({ startedAt: TEST_NOW.getTime() - 601_000 })],
    ["cookie hỏng", `${OIDC_TRANSACTION_COOKIE}=khong-phai-json`],
    // Kẻ tấn công cài cookie tự dựng (chứa state của mình) vào trình duyệt nạn nhân.
    ["cookie ký bằng khóa khác", transactionCookie({}, oidcTransactionKey("khoa-cua-ke-tan-cong"))],
    [
      "cookie không chữ ký",
      `${OIDC_TRANSACTION_COOKIE}=${transactionCookie().split("=")[1]?.split(".")[0] ?? ""}`,
    ],
  ])("%s thì trả 400 OIDC_STATE_MISMATCH", async (_case, cookie) => {
    const fake = createFakeProvider(GOOGLE_IDENTITY);
    const response = await callbackRoute(fake)(
      callbackRequest(`code=abc&state=${TEST_CHECKS.state}`, cookie),
      context("google"),
    );

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("OIDC_STATE_MISMATCH");
    expect(fake.calls).toHaveLength(0);
  });

  it("nonce sai hoặc code đã dùng (OidcCheckFailedError) thì trả 400 OIDC_STATE_MISMATCH", async () => {
    const fake = createFakeProvider(GOOGLE_IDENTITY);
    fake.next = new OidcCheckFailedError("nonce mismatch");

    const response = await callbackRoute(fake)(
      callbackRequest(`code=abc&state=${TEST_CHECKS.state}`, transactionCookie()),
      context("google"),
    );

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("OIDC_STATE_MISMATCH");
  });

  it("email_verified = false thì trả 400 EMAIL_NOT_VERIFIED_BY_PROVIDER, không tạo tài khoản hay phiên", async () => {
    const fake = createFakeProvider({ ...GOOGLE_IDENTITY, emailVerified: false });

    // testDeps() ném lỗi nếu handler gọi tới CSDL.
    const response = await callbackRoute(fake)(
      callbackRequest(`code=abc&state=${TEST_CHECKS.state}`, transactionCookie()),
      context("google"),
    );

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("EMAIL_NOT_VERIFIED_BY_PROVIDER");
    expect(setCookies(response).some((cookie) => cookie.startsWith("ud_session="))).toBe(false);
  });

  it.each([
    // State không khớp: cookie có thể của tab khác nên không mang returnTo theo.
    ["wrong", "error=oidc_state_mismatch"],
    [TEST_CHECKS.state, "error=email_not_verified_by_provider&returnTo=%2Fcompetitions"],
  ])("trình duyệt về trang đăng nhập khi gặp lỗi: state %s thì ?%s", async (state, query) => {
    const fake = createFakeProvider({ ...GOOGLE_IDENTITY, emailVerified: false });
    const request = callbackRequest(`code=abc&state=${state}`, transactionCookie());
    request.headers.set("sec-fetch-mode", "navigate");
    const response = await callbackRoute(fake)(request, context("google"));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${TEST_ORIGIN}/login?${query}`);
    expect(setCookies(response).some((cookie) => cookie.startsWith("ud_session="))).toBe(false);
  });

  it("nonce sai hoặc code đã dùng nhưng giao dịch hợp lệ thì giữ returnTo và xóa cookie ud_oidc", async () => {
    const fake = createFakeProvider(GOOGLE_IDENTITY);
    fake.next = new OidcCheckFailedError("nonce mismatch");
    const request = callbackRequest(`code=abc&state=${TEST_CHECKS.state}`, transactionCookie());
    request.headers.set("sec-fetch-mode", "navigate");

    const response = await callbackRoute(fake)(request, context("google"));

    expect(response.headers.get("location")).toBe(
      `${TEST_ORIGIN}/login?error=oidc_state_mismatch&returnTo=%2Fcompetitions`,
    );
    expect(setCookies(response)).toContainEqual(
      expect.stringMatching(/^ud_oidc=; Path=\/api\/v1\/auth\/oidc; Max-Age=0/),
    );
  });

  it("WebView không gửi Sec-Fetch-Mode nhưng có Accept text/html vẫn chuyển về trang lỗi", async () => {
    const fake = createFakeProvider({ ...GOOGLE_IDENTITY, emailVerified: false });
    const request = callbackRequest(`code=abc&state=${TEST_CHECKS.state}`, transactionCookie());
    request.headers.set("accept", "text/html,application/xhtml+xml");

    const response = await callbackRoute(fake)(request, context("google"));

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `${TEST_ORIGIN}/login?error=email_not_verified_by_provider&returnTo=%2Fcompetitions`,
    );
  });

  it.each(["/", "//evil.example", "https://evil.example"])(
    "returnTo %s trong giao dịch không được đưa vào trang lỗi",
    async (returnTo) => {
      const response = await callbackRoute()(
        callbackRequest(
          `error=access_denied&state=${TEST_CHECKS.state}`,
          transactionCookie({ returnTo }),
        ),
        context("google"),
      );

      expect(response.headers.get("location")).toBe(`${TEST_ORIGIN}/login?error=access_denied`);
    },
  );

  it("người dùng hủy ở Google thì về /login?error=access_denied kèm returnTo và xóa cookie ud_oidc", async () => {
    const response = await callbackRoute()(
      callbackRequest(`error=access_denied&state=${TEST_CHECKS.state}`, transactionCookie()),
      context("google"),
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `${TEST_ORIGIN}/login?error=access_denied&returnTo=%2Fcompetitions`,
    );
    expect(setCookies(response)).toContainEqual(
      expect.stringMatching(/^ud_oidc=; Path=\/api\/v1\/auth\/oidc; Max-Age=0/),
    );
  });

  it("mã lỗi lạ từ nhà cung cấp không được chép nguyên vào URL", async () => {
    const response = await callbackRoute()(
      callbackRequest(`error=%3Cscript%3E&state=${TEST_CHECKS.state}`, transactionCookie()),
      context("google"),
    );

    expect(response.headers.get("location")).toBe(
      `${TEST_ORIGIN}/login?error=oidc_error&returnTo=%2Fcompetitions`,
    );
  });
});

describe("resolvePostLoginTarget", () => {
  it("mặc định sinh viên về /feed, tài khoản bị khóa về /login, vai trò khác về /", () => {
    expect(resolvePostLoginTarget("/", "STUDENT", "ACTIVE")).toBe("/feed");
    expect(resolvePostLoginTarget("/", "STUDENT", "SUSPENDED")).toBe("/login");
    expect(resolvePostLoginTarget("/", "ADMIN", "ACTIVE")).toBe("/");
    expect(resolvePostLoginTarget("/", "STAFF", "ACTIVE")).toBe("/");
  });

  it("giữ nguyên returnTo cụ thể cho mọi vai trò", () => {
    expect(resolvePostLoginTarget("/competitions/abc", "STUDENT", "ACTIVE")).toBe(
      "/competitions/abc",
    );
    expect(resolvePostLoginTarget("/invitations/tok", "STUDENT", "SUSPENDED")).toBe(
      "/invitations/tok",
    );
    expect(resolvePostLoginTarget("/admin", "ADMIN", "ACTIVE")).toBe("/admin");
  });
});
