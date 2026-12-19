import { closeSavedConnectionsBetween, createSavedMessage } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import * as endpoints from "./endpoints";
import * as handlers from "./handlers";

const now = new Date("2026-12-20T13:09:30Z");
let db: IsolatedTestDatabase;
let factories: TestFactories;
let events: string[];

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t101_blocks");
  factories = createTestFactories(db.prisma);
});
beforeEach(async () => {
  await db.reset();
  events = [];
});
afterAll(async () => db?.drop());

const deps: handlers.AliasBlockDeps = {
  prisma: () => db.prisma,
  now: () => now,
  publish: (message) => {
    events.push(message);
    return Promise.resolve();
  },
  logger: { error: () => undefined },
};
const post = apiRoute(endpoints.createAliasBlockEndpoint, handlers.createAliasBlockHandler(deps));
const remove = apiRoute(
  endpoints.deleteAliasBlockEndpoint,
  handlers.createDeleteAliasBlockHandler(deps),
);
const list = apiRoute(
  endpoints.listAliasBlocksEndpoint,
  handlers.createListAliasBlocksHandler(deps),
);

async function setup() {
  const session = await factories.dropSession();
  const room = await db.prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: new Date(now.getTime() - 90_000),
      choiceEndsAt: now,
    },
  });
  const a = await factories.user({ verificationStatus: "DOMAIN_VERIFIED" });
  const b = await factories.user({ verificationStatus: "DOMAIN_VERIFIED" });
  const outsider = await factories.user({ verificationStatus: "DOMAIN_VERIFIED" });
  const participantA = await db.prisma.dropParticipant.create({
    data: {
      sessionId: session.id,
      roomId: room.id,
      userId: a.id,
      side: "SOLO",
      alias: "Mây",
      isDecider: true,
    },
  });
  const participantB = await db.prisma.dropParticipant.create({
    data: {
      sessionId: session.id,
      roomId: room.id,
      userId: b.id,
      side: "SOLO",
      alias: "Gió",
      isDecider: true,
    },
  });
  const connection = await db.prisma.savedConnection.create({
    data: { roomId: room.id, createdAt: now, expiresAt: new Date(now.getTime() + 7 * 86_400_000) },
  });
  async function actor(user: typeof a) {
    const { token } = await createSession(db.prisma, {
      userId: user.id,
      systemRole: user.systemRole,
      userAgent: "vitest",
      now,
    });
    return (method: string, path: string, body?: unknown) => {
      const url = `http://localhost/api/v1/${path}`;
      return apiRouteFor(method)(
        new Request(url, {
          method,
          headers: {
            cookie: `${SESSION_COOKIE}=${token}`,
            [CSRF_HEADER]: deriveCsrfToken(token),
            "content-type": "application/json",
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
        { params: Promise.resolve({ blockId: path.split("/").at(-1) }) },
      );
    };
  }
  const requestA = await actor(a);
  const requestB = await actor(b);
  const requestOutsider = await actor(outsider);
  return {
    a,
    b,
    outsider,
    participantA,
    participantB,
    connection,
    requestA,
    requestB,
    requestOutsider,
  };
}

function apiRouteFor(method: string) {
  if (method === "POST") return post;
  if (method === "DELETE") return remove;
  return list;
}

const blockBody = { contextType: "SAVED_CONNECTION", alias: "Gió" } as const;

async function createFeedPair(posterId: string, commenterId: string, status: "OPEN" | "REVEALED") {
  const { id: postId } = await db.prisma.feedPost.create({
    data: { authorId: posterId, body: "Ý tưởng" },
  });
  await db.prisma.feedAlias.createMany({
    data: [
      { postId, userId: posterId, alias: "Nắng" },
      { postId, userId: commenterId, alias: "Mưa" },
    ],
  });
  const { id: commentId } = await db.prisma.feedComment.create({
    data: { postId, authorId: commenterId, directionTag: "RISK", body: "Góp ý" },
  });
  const hour = 3_600_000;
  const expiresAt = new Date(now.getTime() + (status === "OPEN" ? 72 : -1) * hour);
  return db.prisma.feedConnection.create({
    data: {
      postId,
      commentId,
      posterId,
      commenterId,
      requesterId: posterId,
      status,
      requestExpiresAt: now,
      openedAt: new Date(expiresAt.getTime() - 72 * hour),
      expiresAt,
      revealDeadline: new Date(expiresAt.getTime() + 24 * hour),
      ...(status === "REVEALED" && {
        revealedAt: now,
        revealByPoster: true,
        revealByCommenter: true,
      }),
    },
  });
}

it.each(["OPEN", "REVEALED"] as const)(
  "API-70 closes %s FEED and SAVED together and keeps both closed after unblock",
  async (status) => {
    const { a, b, requestA, requestB, connection } = await setup();
    const feed = await createFeedPair(a.id, b.id, status);
    const [request, blocker, alias] =
      status === "OPEN" ? ([requestA, a, "Mưa"] as const) : ([requestB, b, "Nắng"] as const);
    const body = { contextType: "FEED_CONNECTION", contextId: feed.id, alias };
    const response = await request("POST", "alias-blocks", body);
    expect(response.status).toBe(201);
    const { blockId } = (await response.json()) as { blockId: string };
    async function checkClosed() {
      expect(
        await db.prisma.feedConnection.findUniqueOrThrow({ where: { id: feed.id } }),
      ).toMatchObject({ status: "CLOSED", closedById: blocker.id });
      expect(
        await db.prisma.savedConnection.findUniqueOrThrow({ where: { id: connection.id } }),
      ).toMatchObject({ status: "CLOSED" });
      expect(events).toHaveLength(2);
      const messages = events.map((message): unknown => JSON.parse(message));
      expect(messages).toMatchObject([
        {
          type: "channel_status_changed",
          payload: { channelType: "SAVED", channelId: connection.id, status: "CLOSED" },
        },
        {
          type: "channel_status_changed",
          payload: { channelType: "FEED", channelId: feed.id, status: "CLOSED" },
        },
      ]);
    }
    await checkClosed();
    expect((await request("POST", "alias-blocks", body)).status).toBe(409);
    expect((await request("DELETE", `alias-blocks/${blockId}`)).status).toBe(204);
    await checkClosed();
  },
);

it("API-70/150 preserves alias privacy, scopes ownership, closes SAVED in-transaction and emits WS-16 after commit", async () => {
  const fixture = await setup();
  const body = { ...blockBody, contextId: fixture.connection.id };
  const created = await fixture.requestA("POST", "alias-blocks", body);
  expect(created.status).toBe(201);
  const { blockId } = (await created.json()) as { blockId: string };
  expect(blockId).toMatch(/^[0-9a-f-]{36}$/);
  expect(
    await db.prisma.savedConnection.findUniqueOrThrow({ where: { id: fixture.connection.id } }),
  ).toMatchObject({ status: "CLOSED" });
  expect(events).toHaveLength(1);
  expect(events[0]).toContain('"channelType":"SAVED"');
  expect(events[0]).toContain('"status":"CLOSED"');
  expect(events[0]).not.toContain(fixture.b.id);

  const rows = await fixture.requestA("GET", "alias-blocks");
  const responseBody = await rows.text();
  expect(rows.status).toBe(200);
  expect(responseBody).toContain("Gió");
  expect(responseBody).not.toContain("blocked_user_id");
  expect(responseBody).not.toContain(fixture.b.id);

  expect((await fixture.requestB("POST", "alias-blocks", body)).status).toBe(404);
  expect((await fixture.requestA("POST", "alias-blocks", body)).status).toBe(409);
  expect((await fixture.requestOutsider("DELETE", `alias-blocks/${blockId}`)).status).toBe(204);
  expect(await db.prisma.aliasBlock.count({ where: { id: blockId } })).toBe(1);
  expect((await fixture.requestA("DELETE", `alias-blocks/${blockId}`)).status).toBe(204);
  expect((await fixture.requestA("DELETE", `alias-blocks/${blockId}`)).status).toBe(204);
  expect(await db.prisma.aliasBlock.count({ where: { id: blockId } })).toBe(0);
});

it("rollback block và kênh FEED khi không đóng được kênh SAVED", async () => {
  const fixture = await setup();
  const feed = await createFeedPair(fixture.a.id, fixture.b.id, "OPEN");
  await db.prisma.$executeRawUnsafe(`
    CREATE FUNCTION reject_saved_block_close() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.status = 'CLOSED' THEN RAISE EXCEPTION 'test block rollback'; END IF;
      RETURN NEW;
    END;
    $$
  `);
  await db.prisma.$executeRawUnsafe(`
    CREATE TRIGGER reject_saved_block_close BEFORE UPDATE OF status ON saved_connections
    FOR EACH ROW EXECUTE FUNCTION reject_saved_block_close()
  `);
  const response = await fixture.requestA("POST", "alias-blocks", {
    ...blockBody,
    contextId: fixture.connection.id,
  });
  await db.prisma.$executeRawUnsafe("DROP TRIGGER reject_saved_block_close ON saved_connections");
  await db.prisma.$executeRawUnsafe("DROP FUNCTION reject_saved_block_close()");
  expect(response.status).toBe(500);
  expect(await db.prisma.aliasBlock.count()).toBe(0);
  expect(
    await db.prisma.feedConnection.findUniqueOrThrow({ where: { id: feed.id } }),
  ).toMatchObject({ status: "OPEN", closedById: null });
  expect(
    await db.prisma.savedConnection.findUniqueOrThrow({ where: { id: fixture.connection.id } }),
  ).toMatchObject({ status: "OPEN" });
  expect(events).toHaveLength(0);
});

it("serializes block creation against a concurrent SAVED message send", async () => {
  const fixture = await setup();
  const messageId = crypto.randomUUID();
  const [response, stored] = await Promise.all([
    fixture.requestA("POST", "alias-blocks", { ...blockBody, contextId: fixture.connection.id }),
    createSavedMessage(db.prisma, {
      id: messageId,
      connectionId: fixture.connection.id,
      participantId: fixture.participantB.id,
      body: "parallel send",
      createdAt: now,
      purgeAfter: new Date(now.getTime() + 90 * 86_400_000),
    }),
  ]);
  expect(response.status).toBe(201);
  expect(
    await db.prisma.savedConnection.findUniqueOrThrow({ where: { id: fixture.connection.id } }),
  ).toMatchObject({ status: "CLOSED" });
  expect(
    await db.prisma.savedConnectionMessage.count({
      where: { connectionId: fixture.connection.id },
    }),
  ).toBe(stored ? 1 : 0);
  expect(await closeSavedConnectionsBetween(db.prisma, fixture.a.id, fixture.b.id, now)).toEqual(
    [],
  );
});
