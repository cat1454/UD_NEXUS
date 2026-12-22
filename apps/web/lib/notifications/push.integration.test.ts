// Test tích hợp T-085 trên PostgreSQL thật: API-76 (N12).
import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createUser } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { createPushSubscriptionEndpoint, deletePushSubscriptionEndpoint } from "./endpoints";
import type { NotificationDeps } from "./handlers";
import {
  createDeletePushSubscriptionHandler,
  createPushSubscriptionHandler,
} from "./push-handlers";

const URL_76 = "http://localhost:3000/api/v1/me/push-subscriptions";
const none = { params: Promise.resolve({}) };
let db: TestDatabase;
let prisma: PrismaClient;
let clock = Date.parse("2026-12-22T08:00:00.000Z");
let counter = 0;

// Mỗi yêu cầu muộn hơn một giây để thứ tự cập nhật thiết bị rõ ràng.
const deps: NotificationDeps = { prisma: () => prisma, now: () => new Date((clock += 1_000)) };

beforeAll(async () => {
  db = await createTestDatabase("it_t085web");
  prisma = db.prisma;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function account() {
  const user = await createUser(prisma);
  const session = await createSession(prisma, {
    userId: user.id,
    systemRole: "STUDENT",
    userAgent: "vitest",
    now: new Date(clock),
  });
  return {
    id: user.id,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: deriveCsrfToken(session.token),
      "content-type": "application/json",
      "user-agent": `Trinh duyet ${"x".repeat(300)}`,
    } as Record<string, string>,
  };
}

function device(overrides: Record<string, unknown> = {}) {
  counter += 1;
  const mark = String(counter).padStart(4, "0");
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${mark}`,
    keys: { p256dh: `B${mark}${"a".repeat(82)}`, auth: `${mark}${"b".repeat(18)}` },
    ...overrides,
  };
}

function call(method: "POST" | "DELETE", headers: Record<string, string>, body: unknown) {
  const request = new Request(URL_76, { method, headers, body: JSON.stringify(body) });
  return method === "POST"
    ? apiRoute(createPushSubscriptionEndpoint, createPushSubscriptionHandler(deps))(request, none)
    : apiRoute(deletePushSubscriptionEndpoint, createDeletePushSubscriptionHandler(deps))(
        request,
        none,
      );
}

const devicesOf = (userId: string) =>
  prisma.pushSubscription.findMany({ where: { userId }, orderBy: { updatedAt: "asc" } });

describe("API-76", () => {
  it("đăng ký thiết bị theo PushSubscription.toJSON(), ánh xạ khóa đúng cột", async () => {
    const user = await account();
    const body = device({ expirationTime: null });

    const response = await call("POST", user.headers, body);

    expect(response.status).toBe(201);
    const [row] = await devicesOf(user.id);
    expect(await response.json()).toEqual({ id: row?.id });
    expect(row).toMatchObject({
      endpoint: body.endpoint,
      p256dh: body.keys.p256dh,
      authSecret: body.keys.auth,
    });
    expect(row?.userAgent).toHaveLength(255);
  });

  it("đăng ký lại cùng endpoint thì cập nhật khóa, không tạo thêm dòng", async () => {
    const user = await account();
    const first = device();
    await call("POST", user.headers, first);
    const renewed = { ...first, keys: device().keys };

    expect((await call("POST", user.headers, renewed)).status).toBe(201);

    const rows = await devicesOf(user.id);
    expect(rows.map((row) => row.p256dh)).toEqual([renewed.keys.p256dh]);
  });

  it("cùng trình duyệt đổi tài khoản thì chuyển đăng ký; khóa khác thì 409 và giữ nguyên chủ cũ", async () => {
    const [first, second] = [await account(), await account()];
    const body = device();
    await call("POST", first.headers, body);

    const stolen = await call("POST", second.headers, { ...body, keys: device().keys });
    expect(stolen.status).toBe(409);
    expect(((await stolen.json()) as ErrorBody).errorCode).toBe("CONFLICT");
    expect(await devicesOf(first.id)).toHaveLength(1);

    expect((await call("POST", second.headers, body)).status).toBe(201);
    expect(await devicesOf(first.id)).toHaveLength(0);
    expect(await devicesOf(second.id)).toHaveLength(1);
  });

  it("giữ tối đa 5 thiết bị, bỏ thiết bị lâu không cập nhật nhất", async () => {
    const user = await account();
    const bodies = Array.from({ length: 6 }, () => device());
    for (const body of bodies) await call("POST", user.headers, body);

    expect((await devicesOf(user.id)).map((row) => row.endpoint)).toEqual(
      bodies.slice(1).map((body) => body.endpoint),
    );
  });

  it("chỉ chủ đăng ký hủy được; hủy lặp lại vẫn 204", async () => {
    const [owner, other] = [await account(), await account()];
    const { endpoint, ...rest } = device();
    await call("POST", owner.headers, { endpoint, ...rest });

    expect((await call("DELETE", other.headers, { endpoint })).status).toBe(204);
    expect(await devicesOf(owner.id)).toHaveLength(1);
    expect((await call("DELETE", owner.headers, { endpoint })).status).toBe(204);
    expect((await call("DELETE", owner.headers, { endpoint })).status).toBe(204);
    expect(await devicesOf(owner.id)).toHaveLength(0);
  });

  it("từ chối endpoint ngoài dịch vụ push (chống SSRF) và khóa sai", async () => {
    const user = await account();
    const internal = await call("POST", user.headers, device({ endpoint: "https://10.0.0.1/x" }));
    const badKeys = await call("POST", user.headers, device({ keys: { p256dh: "x", auth: "y" } }));

    expect([internal.status, badKeys.status]).toEqual([400, 400]);
    expect(await devicesOf(user.id)).toHaveLength(0);
  });

  it("cần đăng nhập và CSRF", async () => {
    const user = await account();
    const { [CSRF_HEADER]: _, ...withoutCsrf } = user.headers;

    expect((await call("POST", { "content-type": "application/json" }, device())).status).toBe(401);
    const noCsrf = await call("POST", withoutCsrf, device());
    expect(((await noCsrf.json()) as ErrorBody).errorCode).toBe("CSRF_INVALID");
  });
});
