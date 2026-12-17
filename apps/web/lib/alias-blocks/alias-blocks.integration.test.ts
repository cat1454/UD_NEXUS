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

it("rollback block khi không đóng được kênh SAVED", async () => {
  const fixture = await setup();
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
