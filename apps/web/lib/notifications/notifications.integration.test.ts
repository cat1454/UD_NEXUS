// Test tích hợp T-044 trên PostgreSQL thật: API-73, API-74, API-75 (U12, N12).
import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createOrganizerUnit } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import {
  getNotificationPreferencesEndpoint,
  listNotificationsEndpoint,
  markNotificationsReadEndpoint,
  updateNotificationPreferencesEndpoint,
} from "./endpoints";
import {
  createGetNotificationPreferencesHandler,
  createListNotificationsHandler,
  createMarkNotificationsReadHandler,
  createUpdateNotificationPreferencesHandler,
  type NotificationDeps,
} from "./handlers";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-15T08:00:00.000Z");
const none = { params: Promise.resolve({}) };

let db: TestDatabase;
let prisma: PrismaClient;
let counter = 0;

interface Account {
  readonly id: string;
  readonly headers: Record<string, string>;
}

beforeAll(async () => {
  db = await createTestDatabase("it_t044web");
  prisma = db.prisma;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

const deps: NotificationDeps = { prisma: () => prisma, now: () => NOW };

async function account(systemRole = "STUDENT"): Promise<Account> {
  counter += 1;
  const user = await prisma.user.create({
    data: {
      email: `u${counter}@gmail.com`,
      fullName: `Người dùng ${counter}`,
      authProvider: "GOOGLE",
      providerSubject: `sub-${counter}`,
      systemRole,
      verificationStatus: "DOMAIN_VERIFIED",
    },
  });
  const session = await createSession(prisma, {
    userId: user.id,
    systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  return {
    id: user.id,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: deriveCsrfToken(session.token),
      "content-type": "application/json",
    },
  };
}

let seconds = 0;
function notify(userId: string, overrides: Record<string, unknown> = {}) {
  seconds += 1;
  return prisma.notification.create({
    data: {
      userId,
      eventType: "DEADLINE_24H",
      channel: "IN_APP",
      title: `Thông báo ${seconds}`,
      createdAt: new Date(NOW.getTime() - 60_000 + seconds * 1000),
      ...overrides,
    },
  });
}

function list(who: Account | null, query = "") {
  const GET = apiRoute(listNotificationsEndpoint, createListNotificationsHandler(deps));
  return GET(
    new Request(`${ORIGIN}/api/v1/notifications${query}`, { headers: who?.headers }),
    none,
  );
}

function markRead(who: Account | null, body: unknown) {
  const POST = apiRoute(markNotificationsReadEndpoint, createMarkNotificationsReadHandler(deps));
  return POST(
    new Request(`${ORIGIN}/api/v1/notifications/read`, {
      method: "POST",
      headers: who?.headers,
      body: JSON.stringify(body),
    }),
    none,
  );
}

function getPreferences(who: Account | null) {
  const GET = apiRoute(
    getNotificationPreferencesEndpoint,
    createGetNotificationPreferencesHandler(deps),
  );
  return GET(
    new Request(`${ORIGIN}/api/v1/me/notification-preferences`, { headers: who?.headers }),
    none,
  );
}

function putPreferences(who: Account | null, body: unknown) {
  const PUT = apiRoute(
    updateNotificationPreferencesEndpoint,
    createUpdateNotificationPreferencesHandler(deps),
  );
  return PUT(
    new Request(`${ORIGIN}/api/v1/me/notification-preferences`, {
      method: "PUT",
      headers: who?.headers,
      body: JSON.stringify(body),
    }),
    none,
  );
}

interface ListBody {
  data: { id: string; title: string; readAt: string | null; link: string | null }[];
  meta: { page: number; size: number; total: number; totalPages: number };
  unreadCount: number;
}

describe("API-73 GET /api/v1/notifications", () => {
  it("trả 401 khi chưa đăng nhập", async () => {
    const response = await list(null);

    expect(response.status).toBe(401);
    expect(((await response.json()) as ErrorBody).errorCode).toBe("UNAUTHENTICATED");
  });

  it("chỉ trả thông báo trong ứng dụng của người gọi, mới nhất trước, kèm unreadCount", async () => {
    const [me, other] = [await account(), await account()];
    const first = await notify(me.id, { linkPath: "/drop" });
    const second = await notify(me.id, { readAt: NOW });
    const third = await notify(me.id);
    await notify(me.id, { channel: "EMAIL" });
    await notify(other.id);

    const response = await list(me);
    const body = (await response.json()) as ListBody;

    expect(response.status).toBe(200);
    expect(body.data.map((item) => item.id)).toEqual([third.id, second.id, first.id]);
    expect(body.data[2]?.link).toBe("/drop");
    expect(body.data[1]?.readAt).toBe(NOW.toISOString());
    expect(body.unreadCount).toBe(2);
    expect(body.meta).toEqual({ page: 1, size: 20, total: 3, totalPages: 1 });
  });

  it("unreadOnly lọc chưa đọc nhưng unreadCount vẫn là tổng chưa đọc", async () => {
    const me = await account();
    await notify(me.id, { readAt: NOW });
    const unread = await notify(me.id);

    const body = (await (await list(me, "?unreadOnly=true")).json()) as ListBody;

    expect(body.data.map((item) => item.id)).toEqual([unread.id]);
    expect(body.meta.total).toBe(1);
    expect(body.unreadCount).toBe(1);
  });

  it("phân trang theo page và size", async () => {
    const me = await account();
    const created = [await notify(me.id), await notify(me.id), await notify(me.id)];

    const body = (await (await list(me, "?page=2&size=2")).json()) as ListBody;

    expect(body.data.map((item) => item.id)).toEqual([created[0]?.id]);
    expect(body.meta).toEqual({ page: 2, size: 2, total: 3, totalPages: 2 });
  });

  it("trả 400 khi tham số sai", async () => {
    const me = await account();

    expect((await list(me, "?size=101")).status).toBe(400);
    expect((await list(me, "?unreadOnly=maybe")).status).toBe(400);
  });
});

describe("API-74 POST /api/v1/notifications/read", () => {
  it("trả 401 khi chưa đăng nhập và 403 khi thiếu CSRF", async () => {
    const me = await account();

    expect((await markRead(null, { all: true })).status).toBe(401);
    const { [CSRF_HEADER]: _csrf, ...noCsrf } = me.headers;
    const response = await apiRoute(
      markNotificationsReadEndpoint,
      createMarkNotificationsReadHandler(deps),
    )(
      new Request(`${ORIGIN}/api/v1/notifications/read`, {
        method: "POST",
        headers: noCsrf,
        body: JSON.stringify({ all: true }),
      }),
      none,
    );
    expect(response.status).toBe(403);
  });

  it("đánh dấu theo ids, trả 204 và giữ nguyên các thông báo khác", async () => {
    const me = await account();
    const [a, b] = [await notify(me.id), await notify(me.id)];

    const response = await markRead(me, { ids: [a.id] });

    expect(response.status).toBe(204);
    const rows = await prisma.notification.findMany({ where: { userId: me.id } });
    expect(rows.find((row) => row.id === a.id)?.readAt).toEqual(NOW);
    expect(rows.find((row) => row.id === b.id)?.readAt).toBeNull();
  });

  it("all=true đánh dấu mọi thông báo chưa đọc của mình, không đụng người khác và không đổi thời điểm đã đọc", async () => {
    const [me, other] = [await account(), await account()];
    const earlier = new Date("2026-12-01T00:00:00.000Z");
    const alreadyRead = await notify(me.id, { readAt: earlier });
    await notify(me.id);
    const theirs = await notify(other.id);

    expect((await markRead(me, { all: true })).status).toBe(204);

    const mine = await prisma.notification.findMany({ where: { userId: me.id } });
    expect(mine.every((row) => row.readAt !== null)).toBe(true);
    expect(mine.find((row) => row.id === alreadyRead.id)?.readAt).toEqual(earlier);
    expect(
      (await prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } })).readAt,
    ).toBeNull();
  });

  it("bỏ qua mã của người khác mà vẫn trả 204, không lộ mã có tồn tại", async () => {
    const [me, other] = [await account(), await account()];
    const theirs = await notify(other.id);

    const response = await markRead(me, {
      ids: [theirs.id, "0194f000-0000-7000-8000-000000000999"],
    });

    expect(response.status).toBe(204);
    expect(
      (await prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } })).readAt,
    ).toBeNull();
  });

  it("không đánh dấu dòng lịch sử email", async () => {
    const me = await account();
    const email = await notify(me.id, { channel: "EMAIL" });

    await markRead(me, { all: true });

    expect(
      (await prisma.notification.findUniqueOrThrow({ where: { id: email.id } })).readAt,
    ).toBeNull();
  });

  it.each([
    ["thân rỗng", {}],
    ["ids rỗng", { ids: [] }],
    ["ids không phải UUID", { ids: ["abc"] }],
    ["cả ids lẫn all", { ids: ["0194f000-0000-7000-8000-000000000999"], all: true }],
    ["all=false", { all: false }],
    ["trường thừa", { all: true, extra: 1 }],
    [
      "quá 100 ids",
      {
        ids: Array.from(
          { length: 101 },
          (_, i) => `0194f000-0000-7000-8000-${String(i).padStart(12, "0")}`,
        ),
      },
    ],
  ])("trả 400 với %s", async (_name, body) => {
    const me = await account();

    const response = await markRead(me, body);

    expect(response.status).toBe(400);
    expect(((await response.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");
  });
});

interface PreferencesBody {
  preferences: { eventGroup: string; channels: string[] }[];
}

describe("API-75 GET | PUT /api/v1/me/notification-preferences", () => {
  it("trả 401 khi chưa đăng nhập", async () => {
    expect((await getPreferences(null)).status).toBe(401);
    expect(
      (await putPreferences(null, { preferences: [{ eventGroup: "DEADLINE", channels: [] }] }))
        .status,
    ).toBe(401);
  });

  it("GET trả mặc định IN_APP và EMAIL cho đúng 4 nhóm của sinh viên", async () => {
    const student = await account("STUDENT");

    const body = (await (await getPreferences(student)).json()) as PreferencesBody;

    expect(body.preferences.map((item) => item.eventGroup)).toEqual([
      "DROP_REMINDER",
      "REVEAL_ACCEPTED",
      "DEADLINE",
      "RESULTS",
    ]);
    for (const item of body.preferences) expect(item.channels).toEqual(["IN_APP", "EMAIL"]);
  });

  it("sinh viên chỉ chỉnh được ROLE_EVENTS khi quyền BTC còn hiệu lực", async () => {
    const student = await account();
    const unit = await createOrganizerUnit(prisma);
    const member = await prisma.organizerMember.create({
      data: { userId: student.id, organizerUnitId: unit.id, role: "COLLABORATOR" },
    });
    async function roleChannels() {
      const response = await getPreferences(student);
      expect(response.status).toBe(200);
      const body = (await response.json()) as PreferencesBody;
      return body.preferences.find((item) => item.eventGroup === "ROLE_EVENTS")?.channels;
    }
    expect(await roleChannels()).toEqual(["IN_APP", "EMAIL"]);
    const update = (channels: string[]) =>
      putPreferences(student, { preferences: [{ eventGroup: "ROLE_EVENTS", channels }] });
    expect((await update([])).status).toBe(200);
    expect(await roleChannels()).toEqual(["IN_APP"]);
    await prisma.organizerMember.update({
      where: {
        organizerUnitId_userId: { organizerUnitId: member.organizerUnitId, userId: student.id },
      },
      data: { revokedAt: NOW },
    });
    expect(await roleChannels()).toBeUndefined();
    expect((await update(["EMAIL"])).status).toBe(400);
  });

  it("vai trò khác thấy thêm nhóm ROLE_EVENTS", async () => {
    const staff = await account("STAFF");

    const body = (await (await getPreferences(staff)).json()) as PreferencesBody;

    expect(body.preferences.map((item) => item.eventGroup)).toContain("ROLE_EVENTS");
    expect(body.preferences).toHaveLength(5);
  });

  it("PUT tắt email của một nhóm; GET sau đó chỉ còn IN_APP cho nhóm đó, các nhóm khác giữ mặc định", async () => {
    const me = await account();

    const response = await putPreferences(me, {
      preferences: [{ eventGroup: "DEADLINE", channels: ["IN_APP"] }],
    });
    const after = (await (await getPreferences(me)).json()) as PreferencesBody;

    expect(response.status).toBe(200);
    expect(after.preferences.find((item) => item.eventGroup === "DEADLINE")?.channels).toEqual([
      "IN_APP",
    ]);
    expect(after.preferences.find((item) => item.eventGroup === "RESULTS")?.channels).toEqual([
      "IN_APP",
      "EMAIL",
    ]);
    expect(((await response.json()) as PreferencesBody).preferences).toBeDefined();
  });

  it("IN_APP luôn bật dù không gửi lên, kể cả khi channels rỗng", async () => {
    const me = await account();

    const body = (await (
      await putPreferences(me, { preferences: [{ eventGroup: "RESULTS", channels: [] }] })
    ).json()) as PreferencesBody;

    expect(body.preferences.find((item) => item.eventGroup === "RESULTS")?.channels).toEqual([
      "IN_APP",
    ]);
    const row = await prisma.notificationPreference.findUniqueOrThrow({
      where: {
        userId_eventGroup_channel: { userId: me.id, eventGroup: "RESULTS", channel: "IN_APP" },
      },
    });
    expect(row.enabled).toBe(true);
  });

  it("PUT lặp lại ghi đè, bật lại email và lưu Web Push khi chọn", async () => {
    const me = await account();
    await putPreferences(me, { preferences: [{ eventGroup: "DEADLINE", channels: [] }] });

    await putPreferences(me, {
      preferences: [{ eventGroup: "DEADLINE", channels: ["EMAIL", "WEB_PUSH", "EMAIL"] }],
    });
    const body = (await (await getPreferences(me)).json()) as PreferencesBody;

    expect(body.preferences.find((item) => item.eventGroup === "DEADLINE")?.channels).toEqual([
      "IN_APP",
      "EMAIL",
      "WEB_PUSH",
    ]);
    expect(
      await prisma.notificationPreference.count({
        where: { userId: me.id, eventGroup: "DEADLINE" },
      }),
    ).toBe(4);
  });

  it("sinh viên chọn ROLE_EVENTS thì bị từ chối và không lưu gì", async () => {
    const student = await account("STUDENT");

    const response = await putPreferences(student, {
      preferences: [
        { eventGroup: "DEADLINE", channels: [] },
        { eventGroup: "ROLE_EVENTS", channels: ["EMAIL"] },
      ],
    });

    expect(response.status).toBe(400);
    const error = (await response.json()) as ErrorBody;
    expect(error.errorCode).toBe("VALIDATION_ERROR");
    expect(JSON.stringify(error.details)).toContain("preferences.1.eventGroup");
    expect(await prisma.notificationPreference.count({ where: { userId: student.id } })).toBe(0);
  });

  it.each([
    ["nhóm lạ", { preferences: [{ eventGroup: "MARKETING", channels: [] }] }],
    ["kênh lạ", { preferences: [{ eventGroup: "DEADLINE", channels: ["SMS"] }] }],
    [
      "nhóm lặp",
      {
        preferences: [
          { eventGroup: "DEADLINE", channels: [] },
          { eventGroup: "DEADLINE", channels: [] },
        ],
      },
    ],
    ["danh sách rỗng", { preferences: [] }],
    ["thiếu preferences", {}],
  ])("trả 400 với %s", async (_name, body) => {
    const me = await account();

    expect((await putPreferences(me, body)).status).toBe(400);
  });
});
