import { beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE } from "@/lib/auth/session";

import { hasSessionCookie, readInitialJson } from "./initial-data";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    }),
}));

beforeEach(() => jar.clear());

describe("readInitialJson", () => {
  it("chuyển đường dẫn, tham số và chỉ cookie phiên cho handler", async () => {
    jar.set(SESSION_COOKIE, "ma-phien");
    jar.set("khac", "khong-gui");
    const handler = vi.fn(async (request: Request, context?: { params: Promise<unknown> }) =>
      Response.json({
        url: new URL(request.url).pathname + new URL(request.url).search,
        cookie: request.headers.get("cookie"),
        params: await context?.params,
      }),
    );

    expect(await readInitialJson(handler, "/api/v1/x?page=2", { slug: "a" })).toEqual({
      url: "/api/v1/x?page=2",
      cookie: `${SESSION_COOKIE}=ma-phien`,
      params: { slug: "a" },
    });
  });

  it.each([401, 404, 429, 500])("API trả %i thì để trình duyệt tự tải lại", async (status) => {
    const handler = () => Promise.resolve(Response.json({ errorCode: "X" }, { status }));
    expect(await readInitialJson(handler, "/api/v1/x")).toBeUndefined();
  });
});

describe("hasSessionCookie", () => {
  it("cookie rỗng hoặc không có thì coi là chưa đăng nhập", async () => {
    expect(await hasSessionCookie()).toBe(false);
    jar.set(SESSION_COOKIE, "");
    expect(await hasSessionCookie()).toBe(false);
    jar.set(SESSION_COOKIE, "ma-phien");
    expect(await hasSessionCookie()).toBe(true);
  });
});
