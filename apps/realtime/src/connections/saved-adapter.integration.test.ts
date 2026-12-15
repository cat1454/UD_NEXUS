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
  type RunningNode,
} from "../testing/harness";

import { createAdapterRegistry } from "./adapter";
import { createSavedConnectionAdapter } from "./saved-adapter";

it("SAVED chỉ hai bên nhận tin bí danh, gửi lặp không nhân đôi và kênh hết hạn chỉ đọc", async () => {
  const db = await createTestDatabase("it_t100_rt");
  const redis = new Redis(readRedisUrlForTest());
  let node: RunningNode | undefined;
  try {
    const prisma = db.prisma;
    const f = createTestFactories(prisma);
    const session = await f.dropSession();
    const now = new Date();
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
    const first = await actor("Mây");
    const second = await actor("Gió");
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
    const send = (clientMsgId: string) =>
      a.timeout(EVENT_TIMEOUT_MS).emitWithAck(CONNECTION_EVENTS.sendChannelMessage, {
        ...channel,
        clientMsgId,
        text: "Xin chào",
      }) as Promise<unknown>;
    expect(await join(other)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await join(a)).toMatchObject({ isReadOnly: false });
    expect(await join(b)).toMatchObject({ isReadOnly: false });
    const event = nextEvent(b, CONNECTION_EVENTS.channelMessageCreated);
    const key = crypto.randomUUID();
    const ack = await send(key);
    expect(ack).toHaveProperty("messageId");
    expect(await event).toMatchObject({ ...channel, text: "Xin chào", alias: "Mây" });
    expect(JSON.stringify(await event)).not.toContain(first.userId);
    expect(await send(key)).toEqual(ack);
    expect(await prisma.savedConnectionMessage.count()).toBe(1);
    await prisma.savedConnection.update({ where: { id }, data: { expiresAt: now } });
    expect(await join(b)).toMatchObject({ isReadOnly: true, status: "EXPIRED" });
    expect(await send(crypto.randomUUID())).toMatchObject({ errorCode: "CONNECTION_NOT_OPEN" });
  } finally {
    disconnectAll();
    await stopNode(node);
    redis.disconnect();
    await db.drop();
  }
}, 120000);
