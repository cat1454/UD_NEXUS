import { CONSENT_POLICY_VERSION, CONNECTIONS_NAMESPACE, CONNECTION_EVENTS } from "@ud-nexus/core";
import { createTestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { Redis } from "ioredis";
import { it, expect } from "vitest";

import {
  EVENT_TIMEOUT_MS,
  connect,
  connectOutcome,
  createSession,
  disconnectAll,
  nextEvent,
  readRedisUrlForTest,
  startNode,
  stopNode,
  waitForAdapterSubscribers,
  type RunningNode,
} from "../testing/harness";

import { createAdapterRegistry } from "./adapter";
import { createSavedConnectionAdapter } from "./saved-adapter";

const CONNECTIONS_ADAPTER_CHANNEL = `socket.io-request#${CONNECTIONS_NAMESPACE}#`;

type Prisma = Awaited<ReturnType<typeof createTestDatabase>>["prisma"];

/** Phòng ONE_ON_ONE đã chốt CONNECTION_SAVED, hai người quyết định đã chấp thuận CHAT_HISTORY. */
async function seedSavedConnection(prisma: Prisma, now: Date) {
  const f = createTestFactories(prisma);
  const session = await f.dropSession();
  const room = await prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: new Date(now.getTime() - 90000),
      choiceEndsAt: now,
    },
  });
  const { id } = await prisma.savedConnection.create({
    data: { roomId: room.id, expiresAt: new Date(now.getTime() + 7 * 86400000) },
  });
  const actor = async (alias: string) => {
    const user = await createSession(prisma);
    await prisma.dropParticipant.create({
      data: {
        userId: user.userId,
        sessionId: session.id,
        roomId: room.id,
        alias,
        isDecider: true,
        side: "SOLO",
      },
    });
    await f.consentRecord({
      userId: user.userId,
      purpose: "CHAT_HISTORY",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    });
    return user;
  };
  return { id, first: await actor("Mây"), second: await actor("Gió") };
}

it("SAVED chỉ hai bên nhận tin bí danh, gửi lặp không nhân đôi và kênh hết hạn chỉ đọc", async () => {
  const db = await createTestDatabase("it_t100_rt");
  const redis = new Redis(readRedisUrlForTest());
  let node: RunningNode | undefined;
  try {
    const prisma = db.prisma;
    const now = new Date();
    const { id, first, second } = await seedSavedConnection(prisma, now);
    const stranger = await createSession(prisma);
    const server = await startNode(prisma, {
      connectionAdapters: createAdapterRegistry([createSavedConnectionAdapter({ prisma, redis })]),
    });
    node = server;
    async function open(token: string) {
      const socket = connect(server, { token, namespace: CONNECTIONS_NAMESPACE });
      expect(await connectOutcome(socket)).toBe("connected");
      return socket;
    }
    const a = await open(first.token),
      b = await open(second.token),
      other = await open(stranger.token);
    const channel = { channelId: id, channelType: "SAVED" };
    const join = (socket: typeof a) =>
      socket
        .timeout(EVENT_TIMEOUT_MS)
        .emitWithAck(CONNECTION_EVENTS.joinChannel, channel) as Promise<unknown>;
    const send = (clientMsgId: string, socket = a) =>
      socket.timeout(EVENT_TIMEOUT_MS).emitWithAck(CONNECTION_EVENTS.sendChannelMessage, {
        ...channel,
        clientMsgId,
        text: "Xin chào",
      }) as Promise<unknown>;
    expect(await join(other)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await join(a)).toMatchObject({ isReadOnly: false });
    expect(await join(b)).toMatchObject({ isReadOnly: false });
    const event = nextEvent(b, CONNECTION_EVENTS.channelMessageCreated);
    const unread = nextEvent(b, CONNECTION_EVENTS.channelUnreadChanged);
    const key = crypto.randomUUID();
    const ack = await send(key);
    expect(await unread).toEqual(channel);
    expect(ack).toHaveProperty("messageId");
    expect(await event).toMatchObject({ ...channel, text: "Xin chào", alias: "Mây" });
    expect(JSON.stringify(await event)).not.toContain(first.userId);
    expect(await send(key)).toEqual(ack);
    expect(await prisma.savedConnectionMessage.count()).toBe(1);

    // QT12: rút CHAT_HISTORY thì chặn gửi qua socket đang mở.
    await prisma.consentRecord.updateMany({
      where: { userId: first.userId, purpose: "CHAT_HISTORY" },
      data: { withdrawnAt: new Date() },
    });
    expect(await send(crypto.randomUUID())).toMatchObject({ errorCode: "CONSENT_REQUIRED" });
    // Hạn chế ẩn danh, rồi khóa tài khoản, trong lúc socket còn mở: lượt gửi kế tiếp bị từ chối.
    // SUSPENDED bị chặn ngay ở bước tra phiên (session-auth) nên ack là UNAUTHENTICATED.
    await prisma.user.update({
      where: { id: second.userId },
      data: {
        accountStatus: "ANON_RESTRICTED",
        anonRestrictedUntil: new Date(Date.now() + 86400000),
      },
    });
    expect(await send(crypto.randomUUID(), b)).toMatchObject({ errorCode: "ANON_RESTRICTED" });
    await prisma.user.update({
      where: { id: second.userId },
      data: { accountStatus: "SUSPENDED", anonRestrictedUntil: null },
    });
    expect(await send(crypto.randomUUID(), b)).toMatchObject({ errorCode: "UNAUTHENTICATED" });
    expect(await prisma.savedConnectionMessage.count()).toBe(1);

    await prisma.savedConnection.update({ where: { id }, data: { expiresAt: now } });
    expect(await join(a)).toMatchObject({ isReadOnly: true, status: "EXPIRED" });
    expect(await send(crypto.randomUUID())).toMatchObject({ errorCode: "CONNECTION_NOT_OPEN" });
  } finally {
    disconnectAll();
    await stopNode(node);
    redis.disconnect();
    await db.drop();
  }
}, 120000);

it("SAVED qua Redis adapter: hai bên ở hai máy Realtime vẫn nhận tin của nhau", async () => {
  const db = await createTestDatabase("it_t100_rt2");
  const redis = new Redis(readRedisUrlForTest());
  const nodes: RunningNode[] = [];
  try {
    const prisma = db.prisma;
    const { id, first, second } = await seedSavedConnection(prisma, new Date());
    for (let i = 0; i < 2; i += 1) {
      nodes.push(
        await startNode(prisma, {
          connectionAdapters: createAdapterRegistry([
            createSavedConnectionAdapter({ prisma, redis }),
          ]),
        }),
      );
    }
    await waitForAdapterSubscribers(nodes[0]!.redis[0]!, 2, CONNECTIONS_ADAPTER_CHANNEL);
    const open = async (node: RunningNode, token: string) => {
      const socket = connect(node, { token, namespace: CONNECTIONS_NAMESPACE });
      expect(await connectOutcome(socket)).toBe("connected");
      return socket;
    };
    const a = await open(nodes[0]!, first.token);
    const b = await open(nodes[1]!, second.token);
    const channel = { channelId: id, channelType: "SAVED" };
    for (const socket of [a, b]) {
      await socket.timeout(EVENT_TIMEOUT_MS).emitWithAck(CONNECTION_EVENTS.joinChannel, channel);
    }
    const event = nextEvent(b, CONNECTION_EVENTS.channelMessageCreated);
    await a.timeout(EVENT_TIMEOUT_MS).emitWithAck(CONNECTION_EVENTS.sendChannelMessage, {
      ...channel,
      clientMsgId: crypto.randomUUID(),
      text: "Chào từ máy 1",
    });
    expect(await event).toMatchObject({ ...channel, text: "Chào từ máy 1", alias: "Mây" });
    expect(JSON.stringify(await event)).not.toContain(first.userId);
  } finally {
    disconnectAll();
    for (const node of nodes) await stopNode(node);
    redis.disconnect();
    await db.drop();
  }
}, 120000);
