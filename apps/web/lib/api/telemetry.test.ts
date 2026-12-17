import { ApiError } from "@ud-nexus/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { defineEndpoint } from "./endpoint";
import { apiRoute } from "./route";
import { bindActor, logHttp } from "./telemetry";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
it("keeps actor and correlation scoped to each request, never logging raw identifiers", () => {
  const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
  const a = new Request("https://example.org/path?secret=hidden"),
    b = new Request("https://example.org/");
  bindActor(a, "private-user-a");
  bindActor(b, "private-user-b");
  vi.stubEnv("LOG_HMAC_KEY", "a".repeat(32));
  for (const req of [a, b, a])
    logHttp(req, req === a ? "request-a" : "request-b", 200, performance.now());
  vi.stubEnv("LOG_HMAC_KEY", "");
  logHttp(a, "request-c", 200, performance.now());
  const entries = log.mock.calls.map(
    ([line]) => JSON.parse(String(line)) as { actor?: string; correlationId: string },
  );
  expect(JSON.stringify(entries)).not.toMatch(/private-user|hidden/);
  expect(entries.map((e) => e.correlationId)).toEqual([
    "request-a",
    "request-b",
    "request-a",
    "request-c",
  ]);
  expect(entries[0]?.actor).toMatch(/^[0-9a-f]{64}$/);
  expect(entries[0]?.actor).toEqual(entries[2]?.actor);
  expect(entries[0]?.actor).not.toEqual(entries[1]?.actor);
  expect(entries[3]?.actor).toBeUndefined();
});

describe("theo dõi một yêu cầu qua apiRoute", () => {
  const endpoint = defineEndpoint({
    method: "post",
    path: "/api/v1/notes",
    summary: "Ghi chú thử",
    tags: ["Thử"],
    body: z.object({ text: z.string().min(1) }),
    response: { status: 201, description: "Đã tạo" },
  });
  const send = (headers: Record<string, string>, handlerError?: Error) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const route = apiRoute(endpoint, () => {
      if (handlerError !== undefined) throw handlerError;
      return new Response(null, { status: 201 });
    });
    const request = new Request("http://localhost:3000/api/v1/notes?token=abc", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "ud_session=secret", ...headers },
      body: JSON.stringify({ text: "hoa@vku.udn.vn" }),
    });
    const lines = () =>
      [...warn.mock.calls, ...error.mock.calls, ...info.mock.calls].map(
        ([line]) => JSON.parse(String(line)) as Record<string, unknown>,
      );
    return { route, request, lines };
  };

  it("cùng một mã trong header response, thân lỗi và dòng log; log không chứa cookie, query hay thân", async () => {
    const { route, request, lines } = send(
      { "x-correlation-id": "trace-web-000001" },
      new ApiError("FORBIDDEN"),
    );

    const response = await route(request);
    const body = (await response.json()) as { correlationId: string };

    expect(response.headers.get("x-correlation-id")).toBe("trace-web-000001");
    expect(body.correlationId).toBe("trace-web-000001");
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatchObject({
      service: "web",
      event: "http",
      status: 403,
      errorCode: "FORBIDDEN",
      correlationId: "trace-web-000001",
      level: "warn",
    });
    expect(JSON.stringify(lines())).not.toMatch(/secret|abc|hoa@vku|ud_session/);
  });

  it.each(["id with spaces 123", "ngan", "a\nb-0123456789", "x".repeat(200)])(
    "mã không hợp lệ %j bị thay bằng UUID mới, ở header và log",
    async (bad) => {
      const { route, request, lines } = send({ "x-correlation-id": bad.replace("\n", " ") });

      const response = await route(request);

      const id = response.headers.get("x-correlation-id") ?? "";
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
      expect(lines()[0]?.correlationId).toBe(id);
    },
  );

  it("lỗi 500 ghi tên, mã, stack và cùng correlationId với thân lỗi", async () => {
    const failure = Object.assign(new Error("lỗi của hoa@vku.udn.vn"), { code: "ECONNREFUSED" });
    const { route, request, lines } = send({}, failure);

    const response = await route(request);
    const body = (await response.json()) as { correlationId: string };

    expect(lines()[0]).toMatchObject({
      level: "error",
      status: 500,
      correlationId: body.correlationId,
      error: { name: "Error", code: "ECONNREFUSED" },
    });
    expect(JSON.stringify(lines())).not.toContain("hoa@vku");
  });
});
