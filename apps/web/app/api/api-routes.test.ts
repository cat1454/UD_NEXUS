import type { ErrorBody } from "@ud-nexus/core";
import { describe, expect, it } from "vitest";

import { GET as catchAllGet, POST as catchAllPost } from "./[[...path]]/route";
import { GET as docsGet } from "./docs/route";
import { GET as openApiGet } from "./v1/openapi.json/route";

const noParams = { params: Promise.resolve({}) };

describe("GET /api/v1/openapi.json", () => {
  it("trả tài liệu OpenAPI 3.1 có chính endpoint này", async () => {
    const response = await openApiGet(
      new Request("http://localhost:3000/api/v1/openapi.json"),
      noParams,
    );
    const document = (await response.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };

    expect(response.status).toBe(200);
    expect(response.headers.get("x-correlation-id")).not.toBeNull();
    expect(document.openapi).toBe("3.1.0");
    expect(document.paths).toHaveProperty("/api/v1/openapi.json");
  });
});

describe("GET /api/docs", () => {
  it("trả trang Swagger UI đọc /api/v1/openapi.json, tài nguyên CDN có SRI", async () => {
    const response = docsGet(new Request("http://localhost:3000/api/docs"));
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(html).toContain("/api/v1/openapi.json");
    expect(html).toContain('lang="vi"');

    const external = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="https:[^"]+"[^>]*>/g)];
    expect(external).toHaveLength(2);
    for (const [tag] of external) {
      expect(tag).toMatch(/integrity="sha384-[A-Za-z0-9+/=]+"/);
      expect(tag).toContain('crossorigin="anonymous"');
      expect(tag).toMatch(/swagger-ui-dist@\d+\.\d+\.\d+\//);
    }
  });

  it("đặt CSP chỉ cho phép CDN đã ghim và script khởi tạo theo mã băm", async () => {
    const response = docsGet(new Request("http://localhost:3000/api/docs"));
    const csp = response.headers.get("content-security-policy") ?? "";

    expect(csp).toContain("default-src 'none'");
    // Chỉ cho đúng thư mục của phiên bản đã ghim, không cho cả origin jsDelivr.
    expect(csp).toMatch(
      /script-src https:\/\/cdn\.jsdelivr\.net\/npm\/swagger-ui-dist@\d+\.\d+\.\d+\/ 'sha256-[A-Za-z0-9+/=]+'/,
    );
    expect(csp).not.toMatch(/https:\/\/cdn\.jsdelivr\.net[ ;]/);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-correlation-id")).not.toBeNull();

    // Mã băm trong CSP phải khớp đúng script nội tuyến của trang.
    const html = await response.text();
    const inline = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
    const digest = Buffer.from(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inline)),
    ).toString("base64");
    expect(csp).toContain(`'sha256-${digest}'`);
  });
});

describe("/api/* không tồn tại", () => {
  it.each([
    ["GET", catchAllGet],
    ["POST", catchAllPost],
  ])("%s trả 404 NOT_FOUND theo cấu trúc lỗi chung", async (method, handler) => {
    const response = handler(new Request("http://localhost:3000/api/v1/khong-co", { method }));
    const body = (await response.json()) as ErrorBody;

    expect(response.status).toBe(404);
    expect(body).toMatchObject({
      statusCode: 404,
      errorCode: "NOT_FOUND",
      path: "/api/v1/khong-co",
    });
    expect(body.correlationId).toBe(response.headers.get("x-correlation-id"));
  });

  it("đường dẫn /api trần cũng trả 404 JSON", async () => {
    const response = catchAllGet(new Request("http://localhost:3000/api"));
    expect(response.status).toBe(404);
    expect(((await response.json()) as ErrorBody).path).toBe("/api");
  });
});
