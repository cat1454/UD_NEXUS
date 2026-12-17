import {
  ApiError,
  ERROR_CATALOG,
  pageQuerySchema,
  queryArray,
  type ErrorBody,
} from "@ud-nexus/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { defineEndpoint } from "./endpoint";
import { apiRoute, authorizedApiRoute } from "./route";

const endpoint = defineEndpoint({
  method: "post",
  path: "/api/v1/teams/{teamId}/notes",
  summary: "Ghi chú thử",
  tags: ["Thử"],
  params: z.object({ teamId: z.uuid() }),
  query: z.object({ dryRun: z.enum(["true", "false"]).default("false") }),
  body: z.object({ text: z.string().trim().min(1) }),
  response: { status: 201, description: "Đã tạo" },
});

const TEAM_ID = "0193f3a0-7c2e-7b4a-9d1e-2f6a8b0c4d5e";
const URL_BASE = `http://localhost:3000/api/v1/teams/${TEAM_ID}/notes`;

function context(params: Record<string, string | string[]> = { teamId: TEAM_ID }) {
  return { params: Promise.resolve(params) };
}

function post(body: string, init: { url?: string; headers?: Record<string, string> } = {}) {
  return new Request(init.url ?? URL_BASE, {
    method: "POST",
    headers: { "content-type": "application/json", ...init.headers },
    body,
  });
}

async function errorBody(response: Response): Promise<ErrorBody> {
  expect(response.headers.get("content-type")).toContain("application/json");
  return (await response.json()) as ErrorBody;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("apiRoute: dữ liệu hợp lệ", () => {
  it("đưa params, query, body đã kiểm tra vào handler và gắn X-Correlation-Id", async () => {
    const handler = vi.fn(() => Response.json({ ok: true }, { status: 201 }));
    const route = apiRoute(endpoint, handler);

    const response = await route(
      post(JSON.stringify({ text: "  xin chào  " }), { url: `${URL_BASE}?dryRun=true` }),
      context(),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("x-correlation-id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { teamId: TEAM_ID },
        query: { dryRun: "true" },
        body: { text: "xin chào" },
        correlationId: response.headers.get("x-correlation-id"),
      }),
    );
  });

  it("giữ X-Correlation-Id hợp lệ từ request", async () => {
    const route = apiRoute(endpoint, () => new Response(null, { status: 204 }));
    const response = await route(
      post(JSON.stringify({ text: "a" }), { headers: { "x-correlation-id": "req-12345678" } }),
      context(),
    );
    expect(response.headers.get("x-correlation-id")).toBe("req-12345678");
  });

  it("gắn được header cả khi handler trả Response có header bất biến", async () => {
    const route = apiRoute(endpoint, () => Response.redirect("http://localhost:3000/", 302));
    const response = await route(post(JSON.stringify({ text: "a" })), context());

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("http://localhost:3000/");
    expect(response.headers.get("x-correlation-id")).not.toBeNull();
  });

  it("gộp tham số query lặp lại thành mảng", async () => {
    const listEndpoint = defineEndpoint({
      method: "get",
      path: "/api/v1/items",
      summary: "Danh sách thử",
      tags: ["Thử"],
      query: z.object({ tag: z.array(z.string()) }),
      response: { status: 200, description: "OK" },
    });
    const handler = vi.fn(() => Response.json([]));
    await apiRoute(listEndpoint, handler)(
      new Request("http://localhost:3000/api/v1/items?tag=a&tag=b"),
      context({}),
    );
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ query: { tag: ["a", "b"] } }));
  });
});

describe("apiRoute: kiểu dữ liệu vào", () => {
  it("handler nhận params, query, body đúng kiểu, không phải kiểm undefined", async () => {
    // Kiểm ở bước typecheck: nếu kiểu còn `| undefined` thì tsc báo TS18048 ở các dòng dưới.
    const route = apiRoute(endpoint, ({ params, query, body }) =>
      Response.json({ id: params.teamId, dryRun: query.dryRun, length: body.text.length }),
    );
    const response = await route(post(JSON.stringify({ text: "abc" })), context());
    expect(await response.json()).toEqual({ id: TEAM_ID, dryRun: "false", length: 3 });
  });

  it("endpoint không khai báo lược đồ thì handler nhận undefined", async () => {
    const bare = defineEndpoint({
      method: "get",
      path: "/api/v1/ping",
      summary: "Thử",
      tags: ["Thử"],
      response: { status: 204, description: "Không có nội dung" },
    });
    const handler = vi.fn(() => new Response(null, { status: 204 }));
    const response = await apiRoute(bare, handler)(
      new Request("http://localhost:3000/api/v1/ping?x=1"),
      context({}),
    );

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ params: undefined, query: undefined, body: undefined }),
    );
  });

  it("query `__proto__` không đổi prototype của đối tượng query", async () => {
    const protoEndpoint = defineEndpoint({
      method: "get",
      path: "/api/v1/items",
      summary: "Thử",
      tags: ["Thử"],
      query: z.looseObject({}),
      response: { status: 200, description: "OK" },
    });
    let received: unknown;
    await apiRoute(protoEndpoint, ({ query }) => {
      received = query;
      return Response.json({});
    })(new Request("http://localhost:3000/api/v1/items?__proto__=a&__proto__=b"), context({}));

    expect(Object.getPrototypeOf(received)).toBe(Object.prototype);
    expect(Array.isArray(received)).toBe(false);
  });
});

describe("apiRoute: phân trang đi qua bộ kiểm tra", () => {
  const listEndpoint = defineEndpoint({
    method: "get",
    path: "/api/v1/items",
    summary: "Danh sách thử",
    tags: ["Thử"],
    query: pageQuerySchema,
    response: { status: 200, description: "OK" },
  });
  const route = apiRoute(listEndpoint, ({ query }) => Response.json(query));

  it("áp mặc định page 1, size 20", async () => {
    const response = await route(new Request("http://localhost:3000/api/v1/items"), context({}));
    expect(await response.json()).toEqual({ page: 1, size: 20 });
  });

  it.each(["size=101", "page=0", "page=abc", "page=99999999999"])(
    "%s trả 400 VALIDATION_ERROR",
    async (search) => {
      const response = await route(
        new Request(`http://localhost:3000/api/v1/items?${search}`),
        context({}),
      );
      expect(response.status).toBe(400);
      expect((await errorBody(response)).errorCode).toBe("VALIDATION_ERROR");
    },
  );
});

describe("Thứ tự kiểm tra đầu vào", () => {
  it("apiRoute giữ lỗi params trước body khi cả hai không hợp lệ", async () => {
    const request = post("{");
    const response = await apiRoute(endpoint, vi.fn())(request, context({ teamId: "sai" }));
    expect(response.status).toBe(400);
    expect((await errorBody(response)).details).toMatchObject({
      fields: [{ location: "params", field: "teamId" }],
    });
    expect(request.bodyUsed).toBe(false);
  });

  it("authorizedApiRoute chỉ parse params một lần cho bước kiểm quyền và handler", async () => {
    const parse = vi.spyOn(endpoint.params!, "safeParse");
    const route = authorizedApiRoute(endpoint, async (_request, readParams) => {
      const [first, second] = await Promise.all([readParams(), readParams()]);
      expect(second).toBe(first);
      return ({ params }) => Response.json({ same: params === first });
    });
    const response = await route(post(JSON.stringify({ text: "đúng" })), context());
    expect(await response.json()).toEqual({ same: true });
    expect(parse).toHaveBeenCalledTimes(1);
  });
});

describe("apiRoute: lỗi trả cùng một cấu trúc", () => {
  it("params sai định dạng trả 400 VALIDATION_ERROR chỉ rõ vị trí", async () => {
    const handler = vi.fn();
    const response = await apiRoute(endpoint, handler)(
      post(JSON.stringify({ text: "a" }), {
        url: "http://localhost:3000/api/v1/teams/123/notes",
        headers: { "x-correlation-id": "req-12345678" },
      }),
      context({ teamId: "123" }),
    );
    const body = await errorBody(response);

    expect(response.status).toBe(400);
    expect(handler).not.toHaveBeenCalled();
    expect(body).toMatchObject({
      statusCode: 400,
      errorCode: "VALIDATION_ERROR",
      message: ERROR_CATALOG.VALIDATION_ERROR.message,
      hint: ERROR_CATALOG.VALIDATION_ERROR.hint,
      path: "/api/v1/teams/123/notes",
      correlationId: "req-12345678",
      details: { fields: [expect.objectContaining({ location: "params", field: "teamId" })] },
    });
    expect(Date.parse(body.timestamp)).not.toBeNaN();
    expect(response.headers.get("x-correlation-id")).toBe("req-12345678");
  });

  it("query sai trả 400 với location query", async () => {
    const response = await apiRoute(endpoint, vi.fn())(
      post(JSON.stringify({ text: "a" }), { url: `${URL_BASE}?dryRun=maybe` }),
      context(),
    );
    expect((await errorBody(response)).details).toEqual({
      fields: [expect.objectContaining({ location: "query", field: "dryRun" })],
    });
  });

  it("body không phải JSON trả 400 VALIDATION_ERROR", async () => {
    const response = await apiRoute(endpoint, vi.fn())(post("{không phải json"), context());
    const body = await errorBody(response);

    expect(response.status).toBe(400);
    expect(body.errorCode).toBe("VALIDATION_ERROR");
    expect(body.details).toEqual({
      fields: [expect.objectContaining({ location: "body", field: "" })],
    });
  });

  it("thiếu body trả 400 VALIDATION_ERROR", async () => {
    const response = await apiRoute(endpoint, vi.fn())(post(""), context());
    expect(response.status).toBe(400);
    expect((await errorBody(response)).errorCode).toBe("VALIDATION_ERROR");
  });

  it("body thiếu trường trả 400 kèm tên trường", async () => {
    const response = await apiRoute(endpoint, vi.fn())(post("{}"), context());
    expect((await errorBody(response)).details).toEqual({
      fields: [expect.objectContaining({ location: "body", field: "text" })],
    });
  });

  it("ApiError trong handler trả đúng mã HTTP và mã lỗi", async () => {
    const route = apiRoute(endpoint, () => {
      throw new ApiError("TEAM_FULL");
    });
    const response = await route(post(JSON.stringify({ text: "a" })), context());
    const body = await errorBody(response);

    expect(response.status).toBe(409);
    expect(body).toMatchObject({ errorCode: "TEAM_FULL", hint: ERROR_CATALOG.TEAM_FULL.hint });
  });

  it("RATE_LIMITED kèm header Retry-After từ details.retryAfterSeconds", async () => {
    const route = apiRoute(endpoint, () => {
      throw new ApiError("RATE_LIMITED", { details: { retryAfterSeconds: 42 } });
    });
    const response = await route(post(JSON.stringify({ text: "a" })), context());

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
  });

  it.each([Number.NaN, -1, Number.POSITIVE_INFINITY, "5"])(
    "bỏ Retry-After khi retryAfterSeconds = %s không hợp lệ",
    async (retryAfterSeconds) => {
      const route = apiRoute(endpoint, () => {
        throw new ApiError("RATE_LIMITED", { details: { retryAfterSeconds } });
      });
      const response = await route(post(JSON.stringify({ text: "a" })), context());

      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBeNull();
    },
  );

  it("lỗi bất ngờ trả 500 INTERNAL_ERROR, ghi log phía máy chủ, không lộ chi tiết", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const route = apiRoute(endpoint, () => {
      throw new Error("password authentication failed for user postgres");
    });
    const response = await route(
      post(JSON.stringify({ text: "a" }), { headers: { "x-correlation-id": "req-12345678" } }),
      context(),
    );
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toMatchObject({
      errorCode: "INTERNAL_ERROR",
      correlationId: "req-12345678",
    });
    expect(text).not.toContain("password");
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]?.[0])).toContain("req-12345678");
  });
});

describe("apiRoute: queryArray nhận một hoặc nhiều giá trị", () => {
  const filterEndpoint = defineEndpoint({
    method: "get",
    path: "/api/v1/items",
    summary: "Lọc",
    tags: ["Thử"],
    query: z.object({ tag: queryArray(z.string()).optional() }),
    response: { status: 200, description: "OK" },
  });
  const route = apiRoute(filterEndpoint, ({ query }) => Response.json(query));

  it.each([
    ["?tag=a", { tag: ["a"] }],
    ["?tag=a&tag=b", { tag: ["a", "b"] }],
    ["", {}],
  ])("%s", async (search, expected) => {
    const response = await route(new Request(`http://localhost:3000/api/v1/items${search}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expected);
  });
});

describe("apiRoute: body tùy chọn", () => {
  const optional = defineEndpoint({
    method: "post",
    path: "/api/v1/reminders",
    summary: "Nhắc hạn",
    tags: ["Thử"],
    body: z.object({ note: z.string() }).optional(),
    response: { status: 202, description: "OK" },
  });
  const route = apiRoute(optional, ({ body }) => Response.json({ body: body ?? null }));

  it("không gửi thân thì handler nhận undefined", async () => {
    const response = await route(
      new Request("http://localhost:3000/api/v1/reminders", { method: "POST" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ body: null });
  });

  it("thân JSON hỏng vẫn trả 400", async () => {
    const response = await route(
      new Request("http://localhost:3000/api/v1/reminders", { method: "POST", body: "{" }),
    );
    expect(response.status).toBe(400);
  });
});

describe("apiRoute: ghi log lỗi phía máy chủ", () => {
  async function throwing(value: unknown) {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const route = apiRoute(endpoint, () => {
      throw value;
    });
    const response = await route(post(JSON.stringify({ text: "a" })), context());
    return { response, log, warn };
  }

  it("lỗi không có prototype vẫn trả 500 JSON, log không làm vỡ phản hồi", async () => {
    const { response, log } = await throwing(Object.create(null));
    expect(response.status).toBe(500);
    expect((await errorBody(response)).errorCode).toBe("INTERNAL_ERROR");
    expect(log).toHaveBeenCalledOnce();
  });

  it("ghi tên, mã của lỗi nhưng không ghi thông điệp hay nội dung cause", async () => {
    const failure = Object.assign(new Error("query failed for hoa@vku.udn.vn"), { code: "P2002" });
    const { log } = await throwing(failure);
    const line = String(log.mock.calls[0]?.[0]);
    const entry = JSON.parse(line) as { error: { name: string; code: string } };
    expect(entry.error).toMatchObject({ name: "Error", code: "P2002" });
    expect(entry.error).not.toHaveProperty("frames");
    expect(line).not.toContain("hoa@vku.udn.vn");
    expect(line).not.toContain("query failed");

    const plain = await throwing({ code: "ERR_X", detail: "chi tiết" });
    expect(String(plain.log.mock.calls.at(-1)?.[0])).not.toContain("chi tiết");
  });

  it("5xx có chủ đích (ApiError) ghi cảnh báo, không coi là lỗi không xử lý", async () => {
    const { response, log, warn } = await throwing(new ApiError("SERVICE_NOT_READY"));
    expect(response.status).toBe(503);
    expect(log).not.toHaveBeenCalled();
    expect(String(warn.mock.calls[0]?.[0])).toContain("SERVICE_NOT_READY");
  });

  it("lỗi đọc luồng body không phải lỗi dữ liệu nên trả 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const request = post(JSON.stringify({ text: "a" }));
    vi.spyOn(request, "text").mockRejectedValue(new TypeError("terminated"));
    const response = await apiRoute(endpoint, vi.fn())(request, context());
    expect(response.status).toBe(500);
  });
});

describe("apiRoute: route tĩnh", () => {
  it("gọi được không cần context khi endpoint không có params", async () => {
    const route = apiRoute(
      defineEndpoint({
        method: "get",
        path: "/api/v1/ping",
        summary: "Thử",
        tags: ["Thử"],
        response: { status: 200, description: "OK" },
      }),
      () => Response.json({ ok: true }),
    );
    expect((await route(new Request("http://localhost:3000/api/v1/ping"))).status).toBe(200);
  });
});

it("enforces JSON byte limits with or without a declared length", async () => {
  const route = apiRoute(endpoint, () => new Response(null, { status: 201 }));
  const payload = JSON.stringify({ text: "á".repeat(131066) + "a" });
  expect(new TextEncoder().encode(payload)).toHaveLength(262144);
  expect((await route(post(payload), context())).status).toBe(201);
  expect((await route(post(payload + " "), context())).status).toBe(413);
  expect(
    (await route(post("{}", { headers: { "Content-Length": "262145" } }), context())).status,
  ).toBe(413);
  const draft = apiRoute(
    { ...endpoint, maxBodyBytes: 4 * 1024 * 1024 },
    () => new Response(null, { status: 201 }),
  );
  expect((await draft(post(payload + " "), context())).status).toBe(201);
  expect((await draft(post(JSON.stringify({ text: "a".repeat(500_000) })), context())).status).toBe(
    201,
  );
  expect((await draft(post(" ".repeat(4 * 1024 * 1024 + 1)), context())).status).toBe(413);
});

it("beforeBody chạy trước khi đọc thân: lỗi ở bước này trả ngay, không đọc luồng (T-112 M-1)", async () => {
  const handler = vi.fn(() => new Response(null, { status: 201 }));
  const route = apiRoute(endpoint, handler, {
    beforeBody: () => Promise.reject(new ApiError("UNAUTHENTICATED")),
  });
  const request = post(JSON.stringify({ text: "x" }));

  const response = await route(request, context());

  expect(response.status).toBe(401);
  expect(request.bodyUsed).toBe(false);
  expect(handler).not.toHaveBeenCalled();
});

it("beforeBody nhận correlationId của request rồi mới tới handler", async () => {
  const beforeBody = vi.fn(() => Promise.resolve());
  const route = apiRoute(endpoint, () => new Response(null, { status: 201 }), { beforeBody });

  const response = await route(
    post(JSON.stringify({ text: "x" }), { headers: { "x-correlation-id": "corr-12345678" } }),
    context(),
  );

  expect(response.status).toBe(201);
  expect(beforeBody).toHaveBeenCalledWith(expect.any(Request), "corr-12345678");
});
