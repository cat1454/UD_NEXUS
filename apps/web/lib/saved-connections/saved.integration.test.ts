import { CONSENT_POLICY_VERSION, readRedisUrl } from "@ud-nexus/core";
import { expireSavedConnections, createSavedMessage } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { Redis } from "ioredis";
import { beforeAll, afterAll, beforeEach, it, expect } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import * as endpoints from "./endpoints";
import * as handlers from "./handlers";

const start = new Date("2026-12-20T13:09:30Z");
const expiresAt = new Date(start.getTime() + 7 * 86400000);
let now = start;
let db: IsolatedTestDatabase;
let redis: Redis;
let events: string[] = [];
beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t100_web");
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
});
beforeEach(async () => {
  await db.reset();
  now = start;
  events = [];
});
afterAll(async () => {
  redis?.disconnect();
  await db?.drop();
});

const deps: handlers.SavedConnectionDeps = {
  prisma: () => db.prisma,
  redis: () => redis,
  now: () => now,
  publish: (message) => {
    events.push(message);
    return Promise.resolve();
  },
};
const send = apiRoute(
  endpoints.sendSavedMessageEndpoint,
  handlers.createSendSavedMessageHandler(deps),
);
const read = apiRoute(
  endpoints.listSavedMessagesEndpoint,
  handlers.createListSavedMessagesHandler(deps),
);
const close = apiRoute(
  endpoints.closeSavedConnectionEndpoint,
  handlers.createCloseSavedConnectionHandler(deps),
);
const list = apiRoute(
  endpoints.listSavedConnectionsEndpoint,
  handlers.createListSavedConnectionsHandler(deps),
);
const cards = apiRoute(
  endpoints.listTakeawayCardsEndpoint,
  handlers.createListTakeawayCardsHandler(deps),
);

async function setup() {
  const f = createTestFactories(db.prisma);
  const session = await f.dropSession();
  const room = await db.prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: new Date(start.getTime() - 90000),
      choiceEndsAt: start,
    },
  });
  const { id } = await db.prisma.savedConnection.create({
    data: { roomId: room.id, createdAt: start, expiresAt },
  });
  const context = { params: Promise.resolve({ savedConnectionId: id }) };
  async function actor(alias: string, isDecider = true) {
    const user = await f.user();
    const p = await db.prisma.dropParticipant.create({
      data: {
        roomId: room.id,
        sessionId: session.id,
        userId: user.id,
        alias,
        side: "SOLO",
        isDecider,
      },
    });
    await f.consentRecord({
      userId: user.id,
      purpose: "CHAT_HISTORY",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: start,
    });
    const { token } = await createSession(db.prisma, {
      userId: user.id,
      systemRole: user.systemRole,
      userAgent: "vitest",
      now: start,
    });
    function request(path: string, body?: unknown) {
      return new Request("http://localhost:3000/api/v1/" + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          cookie: SESSION_COOKIE + "=" + token,
          [CSRF_HEADER]: deriveCsrfToken(token),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
    }
    const path = "saved-connections/" + id + "/";
    return {
      user,
      participantId: p.id,
      read: (query = "") => read(request(path + "messages" + query), context),
      send: (text = "Xin chào", clientMsgId: string = crypto.randomUUID()) =>
        send(request(path + "messages", { text, clientMsgId }), context),
      close: () => close(request(path + "close", {}), context),
      list: (query = "") => list(request("saved-connections" + query), context),
      cards: () => cards(request("me/takeaway-cards"), context),
    };
  }
  const a = await actor("Mây"),
    b = await actor("Gió"),
    other = await actor("Mưa", false);
  return { id, a, b, other, room };
}
it("API-11 trả thẻ riêng tư của chính chủ, lọc định danh khỏi ý ghim", async () => {
  const { a, b, room } = await setup();
  await db.prisma.takeawayCard.create({
    data: {
      userId: a.user.id,
      roomId: room.id,
      prompt: "Đề bài",
      ownStatement: "Ý của tôi",
      pinnedPoints: [{ alias: "Gió", body: "Ví dụ", userId: b.user.id }],
    },
  });
  expect(await (await a.cards()).json()).toMatchObject({
    data: [{ isPublic: false, pinnedPoints: [{ alias: "Gió", body: "Ví dụ" }] }],
  });
  expect(await (await a.cards()).text()).not.toContain(b.user.id);
  expect(await (await b.cards()).json()).toMatchObject({ data: [] });
});
it("API-53..55 chỉ cho hai người quyết định đọc, gửi, đóng kênh", async () => {
  const { a, other, id } = await setup();
  expect(await (await a.list()).json()).toEqual([
    { savedConnectionId: id, peerAlias: "Gió", status: "OPEN", expiresAt: expiresAt.toISOString() },
  ]);
  expect(await (await other.list()).json()).toEqual([]);
  for (const r of [await other.read(), await other.send(), await other.close()])
    expect(r.status).toBe(404);
  expect((await a.read("?before=" + "-".repeat(36))).status).toBe(400);
});
it("API-54 lọc thông tin liên hệ, gửi đồng thời chỉ ghi và phát một lần", async () => {
  const { a, b } = await setup();
  expect(await (await a.send("test@example.com")).json()).toMatchObject({
    errorCode: "CONTENT_FILTERED",
  });
  const key = crypto.randomUUID();
  const responses = await Promise.all([a.send("Xin chào", key), a.send("Xin chào", key)]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(events).toHaveLength(1);
  expect(events[0]).not.toContain(a.user.id);
  expect(await (await b.read()).json()).toMatchObject({
    data: [{ text: "Xin chào", alias: "Mây", isMine: false }],
    nextCursor: null,
  });
  expect(await db.prisma.savedConnectionMessage.count()).toBe(1);
});
it("đúng 7 ngày ngừng gửi trước khi Worker quét, quét song song chỉ đổi trạng thái một lần", async () => {
  const { a, id } = await setup();
  await db.prisma.savedConnection.update({ where: { id }, data: { expiresAt: start } });
  expect(await (await a.list("?status=EXPIRED")).json()).toMatchObject([{ status: "EXPIRED" }]);
  expect(await (await a.send()).json()).toMatchObject({ errorCode: "CONNECTION_NOT_OPEN" });
  const results = await Promise.all([
    expireSavedConnections(db.prisma, start, 100),
    expireSavedConnections(db.prisma, start, 100),
  ]);
  expect(results.flat()).toEqual([{ id, expiresAt: start }]);
  expect((await a.read()).status).toBe(200);
});
it("API-55 đóng hai lần chỉ phát một sự kiện, không ghi tin đến muộn", async () => {
  const { a, b, id } = await setup();
  expect((await a.close()).status).toBe(200);
  expect((await b.close()).status).toBe(200);
  expect(events).toHaveLength(1);
  expect((await b.send()).status).toBe(409);
  expect(
    await createSavedMessage(db.prisma, {
      connectionId: id,
      participantId: a.participantId,
      id: crypto.randomUUID(),
      body: "Tin muộn",
      createdAt: start,
      purgeAfter: expiresAt,
    }),
  ).toBeNull();
  expect(await db.prisma.savedConnectionMessage.count()).toBe(0);
});
