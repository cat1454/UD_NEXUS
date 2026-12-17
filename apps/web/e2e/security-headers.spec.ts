import { expect, test, type APIResponse } from "@playwright/test";

// T-049: CSP, HSTS, nosniff, Referrer-Policy, frame-ancestors có mặt trên mọi phản hồi. Chạy trên bản
// build production nên đúng header mà staging nhận.

function expectCommonHeaders(response: APIResponse): void {
  const headers = response.headers();
  expect(headers["strict-transport-security"]).toMatch(/max-age=\d+/);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBeTruthy();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
}

test.describe("Header bảo mật", () => {
  test("API-81 không phản chiếu token hoặc cho phép lưu phản hồi lỗi", async ({ request }) => {
    const sentinel = "invalid-invitation-sentinel";
    const response = await request.post(`/api/v1/invitations/${sentinel}/accept`, {
      headers: { "x-correlation-id": sentinel },
    });
    expect(response.status()).toBe(400);
    expectCommonHeaders(response);
    expect(response.headers()["referrer-policy"]).toBe("no-referrer");
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(JSON.stringify([response.headers(), await response.text()])).not.toContain(sentinel);
  });

  test("trang chủ có CSP cho trang", async ({ request }) => {
    const response = await request.get("/");
    expectCommonHeaders(response);
    expect(response.headers()["content-security-policy"]).toContain("default-src 'self'");
  });

  test("trang không tồn tại vẫn có header", async ({ request }) => {
    const response = await request.get("/khong-ton-tai");
    expect(response.status()).toBe(404);
    expectCommonHeaders(response);
  });

  test("Route Handler có CSP chặn hết tài nguyên", async ({ request }) => {
    const response = await request.get("/api/v1/health/live");
    expectCommonHeaders(response);
    expect(response.headers()["content-security-policy"]).toContain("default-src 'none'");
  });

  test("API không tồn tại vẫn có header", async ({ request }) => {
    const response = await request.get("/api/v1/khong-ton-tai");
    expect(response.status()).toBe(404);
    expectCommonHeaders(response);
  });

  test("/api trơn (404) vẫn có CSP chặn hết tài nguyên", async ({ request }) => {
    const response = await request.get("/api");
    expect(response.status()).toBe(404);
    expectCommonHeaders(response);
    expect(response.headers()["content-security-policy"]).toContain("default-src 'none'");
  });

  test("Swagger UI giữ CSP riêng cho jsDelivr", async ({ request }) => {
    const response = await request.get("/api/docs");
    expectCommonHeaders(response);
    expect(response.headers()["content-security-policy"]).toContain("cdn.jsdelivr.net");
  });

  test("tệp tĩnh của Next có header", async ({ page, request }) => {
    await page.goto("/");
    const scriptSrc = await page
      .locator("script[src^='/_next/static/']")
      .first()
      .getAttribute("src");
    expect(scriptSrc).toBeTruthy();
    expectCommonHeaders(await request.get(scriptSrc ?? ""));
  });

  test("trang chủ không vi phạm CSP khi tải", async ({ page }) => {
    const violations: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" && /Content Security Policy/i.test(message.text())) {
        violations.push(message.text());
      }
    });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(violations).toEqual([]);
  });
});
