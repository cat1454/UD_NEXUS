// Namespace /connections với adapter giả của một loại kênh: kiểm điều phối chung (phòng, quyền, ack,
// cầu Redis) chứ không kiểm chính sách của SAVED hay FEED, vốn nằm trong adapter thật của từng loại.
import {
  ApiError,
  CONNECTIONS_BRIDGE_CHANNEL,
  CONNECTIONS_NAMESPACE,
  CONNECTION_EVENTS,
  connectionsBridgeMessage,
  type ChannelStatusChangedPayload,
} from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { HANDSHAKE_ERROR } from "../session-auth";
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

import { createAdapterRegistry, type ConnectionChannelAdapter } from "./adapter";

const logs: string[] = [];
const CHANNEL_ID = "01920000-0000-7000-8000-0000000000c1";
const EXPIRED_ID = "01920000-0000-7000-8000-0000000000c2";
let db: TestDatabase;
let node: RunningNode;
let publisher: Redis;
let partyA: Awaited<ReturnType<typeof createSession>>;
let partyB: Awaited<ReturnType<typeof createSession>>;
let outsider: Awaited<ReturnType<typeof createSession>>;
const sent: string[] = [];

function status(channelId: string, value: string): ChannelStatusChangedPayload {
  return {
    channelType: "FEED",
    channelId,
    status: value,
    expiresAt: null,
    choiceDeadlineAt: null,
    revealed: false,
  };
}

function fakeAdapter(parties: ReadonlySet<string>): ConnectionChannelAdapter {
  return {
    channelType: "FEED",
    authorizeJoin: (channelId, userId) => {
      if (!parties.has(userId)) return Promise.resolve(null);
      const isExpired = channelId === EXPIRED_ID;
      return Promise.resolve({
        isReadOnly: isExpired,
        status: status(channelId, isExpired ? "EXPIRED" : "OPEN"),
      });
    },
    sendMessage: (request) => {
      if (!parties.has(request.userId)) return Promise.reject(new ApiError("NOT_FOUND"));
      if (request.channelId === EXPIRED_ID) {
        return Promise.reject(new ApiError("CONNECTION_NOT_OPEN"));
      }
      const messageId = "01920000-0000-7000-8000-0000000000d" + (sent.length % 10);
      sent.push(request.text);
      return Promise.resolve({
        messageId,
        recipientIds: [...parties].filter((id) => id !== request.userId),
        payload: {
          channelType: "FEED",
          channelId: request.channelId,
          messageId,
          alias: "Bí danh " + (request.userId === partyA.userId ? "A" : "B"),
          text: request.text,
          createdAt: request.now.toISOString(),
        },
      });
    },
    readStatus: (channelId, userId) =>
      Promise.resolve(
        parties.has(userId)
          ? status(channelId, channelId === EXPIRED_ID ? "EXPIRED" : "OPEN")
          : null,
      ),
  };
}

beforeAll(async () => {
  db = await createTestDatabase("it_t104_conn");
  partyA = await createSession(db.prisma);
  partyB = await createSession(db.prisma);
  outsider = await createSession(db.prisma);
  node = await startNode(db.prisma, {
    writeLog: (_level, raw) => logs.push(raw),
    connectionAdapters: createAdapterRegistry([
      fakeAdapter(new Set([partyA.userId, partyB.userId])),
    ]),
  });
  publisher = new Redis(readRedisUrlForTest());
}, 120000);
afterEach(disconnectAll);
afterAll(async () => {
  await publisher?.quit();
  await stopNode(node);
  await db?.drop();
});

async function open(token: string) {
  const socket = connect(node, { token, namespace: CONNECTIONS_NAMESPACE });
  expect(await connectOutcome(socket)).toBe("connected");
  return socket;
}
const join = (socket: ReturnType<typeof connect>, channelId = CHANNEL_ID, channelType = "FEED") =>
  socket.timeout(EVENT_TIMEOUT_MS).emitWithAck(CONNECTION_EVENTS.joinChannel, {
    channelType,
    channelId,
  }) as Promise<Record<string, unknown>>;
const send = (socket: ReturnType<typeof connect>, text: string, channelId = CHANNEL_ID) =>
  socket.timeout(EVENT_TIMEOUT_MS).emitWithAck(CONNECTION_EVENTS.sendChannelMessage, {
    channelType: "FEED",
    channelId,
    clientMsgId: "01920000-0000-7000-8000-0000000000e1",
    text,
  }) as Promise<Record<string, unknown>>;

describe("namespace /connections", () => {
  it("rejects handshakes without a valid session", async () => {
    const socket = connect(node, { namespace: CONNECTIONS_NAMESPACE });
    expect(await connectOutcome(socket)).toBe(HANDSHAKE_ERROR.unauthenticated);
  });

  it("logs channel events with the handshake ID and actual status without exposing message text", async () => {
    const correlationId = "trace-connections-0001";
    const socket = connect(node, {
      token: partyA.token,
      namespace: CONNECTIONS_NAMESPACE,
      correlationId,
    });
    expect(await connectOutcome(socket)).toBe("connected");
    logs.length = 0;
    expect(await join(socket)).toMatchObject({ status: "OPEN" });
    expect(await send(socket, "private-test-text")).toHaveProperty("messageId");
    expect(await join(socket, CHANNEL_ID, "SAVED")).toMatchObject({
      errorCode: "NOT_FOUND",
      correlationId,
    });
    const messages = logs
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.event === "message" && line.correlationId === correlationId);
    expect(messages).toMatchObject([
      { operationId: CONNECTION_EVENTS.joinChannel, status: 200 },
      { operationId: CONNECTION_EVENTS.sendChannelMessage, status: 200 },
      { operationId: CONNECTION_EVENTS.joinChannel, status: 404, errorCode: "NOT_FOUND" },
    ]);
    for (const value of [partyA.userId, partyA.token, CHANNEL_ID, "private-test-text"]) {
      expect(logs.join(" ")).not.toContain(value);
    }
  });

  it("delivers a message to both parties with an alias only", async () => {
    const [a, b] = await Promise.all([open(partyA.token), open(partyB.token)]);
    expect(await join(a)).toMatchObject({ isReadOnly: false, status: "OPEN" });
    expect(await join(b)).toMatchObject({ isReadOnly: false });
    const received = [
      nextEvent(a, CONNECTION_EVENTS.channelMessageCreated),
      nextEvent(b, CONNECTION_EVENTS.channelMessageCreated),
    ];
    const ack = await send(a, "Xin chào");
    expect(ack).toHaveProperty("messageId");
    for (const payload of await Promise.all(received)) {
      expect(payload).toMatchObject({
        channelType: "FEED",
        channelId: CHANNEL_ID,
        text: "Xin chào",
        alias: "Bí danh A",
      });
      expect(JSON.stringify(payload)).not.toContain(partyA.userId);
    }
  });

  it("keeps outsiders and unregistered channel types out", async () => {
    const out = await open(outsider.token);
    expect(await join(out)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await send(out, "Xen vào")).toMatchObject({ errorCode: "NOT_FOUND" });
    const a = await open(partyA.token);
    expect(await join(a, CHANNEL_ID, "SAVED")).toMatchObject({ errorCode: "NOT_FOUND" });
    const heard = new Promise<boolean>((resolve) => {
      out.once(CONNECTION_EVENTS.channelMessageCreated, () => resolve(true));
      setTimeout(() => resolve(false), 400);
    });
    await join(a);
    await send(a, "Chỉ hai bên thấy");
    expect(await heard).toBe(false);
  });

  it("validates bodies and lets the adapter refuse a closed channel", async () => {
    const a = await open(partyA.token);
    expect(
      await a
        .timeout(EVENT_TIMEOUT_MS)
        .emitWithAck(CONNECTION_EVENTS.joinChannel, { channelType: "FEED" }),
    ).toMatchObject({ errorCode: "VALIDATION_ERROR" });
    expect(
      await a.timeout(EVENT_TIMEOUT_MS).emitWithAck(CONNECTION_EVENTS.sendChannelMessage, {
        channelType: "FEED",
        channelId: CHANNEL_ID,
        clientMsgId: "01920000-0000-7000-8000-0000000000e1",
        text: "x",
        userId: partyB.userId,
      }),
    ).toMatchObject({ errorCode: "VALIDATION_ERROR" });
    expect(await join(a, EXPIRED_ID)).toMatchObject({ isReadOnly: true, status: "EXPIRED" });
    expect(await send(a, "Quá hạn", EXPIRED_ID)).toMatchObject({
      errorCode: "CONNECTION_NOT_OPEN",
    });
  });

  it("relays Redis bridge messages to the joined parties only", async () => {
    const [a, out] = await Promise.all([open(partyA.token), open(outsider.token)]);
    await join(a, EXPIRED_ID);
    const heardByOutsider = new Promise<boolean>((resolve) => {
      out.once(CONNECTION_EVENTS.channelStatusChanged, () => resolve(true));
      setTimeout(() => resolve(false), 400);
    });
    const received = nextEvent<ChannelStatusChangedPayload>(
      a,
      CONNECTION_EVENTS.channelStatusChanged,
    );
    await publisher.publish(
      CONNECTIONS_BRIDGE_CHANNEL,
      connectionsBridgeMessage({
        type: "channel_status_changed",
        payload: { ...status(EXPIRED_ID, "REVEALED"), revealed: true },
      }),
    );
    expect(await received).toMatchObject({ status: "REVEALED", revealed: true });
    expect(await heardByOutsider).toBe(false);
    await publisher.publish(CONNECTIONS_BRIDGE_CHANNEL, "không phải JSON");
  });

  it("báo WS-22 vào phòng riêng của bên nhận, kể cả khi chưa mở kênh (T-367)", async () => {
    const [a, b, out] = await Promise.all([
      open(partyA.token),
      open(partyB.token),
      open(outsider.token),
    ]);
    await join(a);
    const heard = (socket: ReturnType<typeof connect>) =>
      new Promise<boolean>((resolve) => {
        socket.once(CONNECTION_EVENTS.channelUnreadChanged, () => resolve(true));
        setTimeout(() => resolve(false), 400);
      });
    // b chưa join_channel: vẫn nhận WS-22 nhờ phòng riêng; người gửi và người ngoài không nhận.
    const toB = nextEvent<Record<string, unknown>>(b, CONNECTION_EVENTS.channelUnreadChanged);
    const [byA, byOutsider] = [heard(a), heard(out)];
    await send(a, "Có ai không");
    expect(await toB).toEqual({ channelType: "FEED", channelId: CHANNEL_ID });
    expect(await byA).toBe(false);
    expect(await byOutsider).toBe(false);

    // Web phát qua Redis: tin mới (recipientIds) và mốc đã đọc (chỉ tab của chính người đọc).
    const fromBridge = nextEvent(b, CONNECTION_EVENTS.channelUnreadChanged);
    await publisher.publish(
      CONNECTIONS_BRIDGE_CHANNEL,
      connectionsBridgeMessage({
        type: "channel_message_created",
        payload: {
          channelType: "FEED",
          channelId: CHANNEL_ID,
          messageId: "01920000-0000-7000-8000-0000000000f1",
          alias: "Bí danh A",
          text: "Qua API",
          createdAt: new Date().toISOString(),
        },
        recipientIds: [partyB.userId],
      }),
    );
    expect(await fromBridge).toEqual({ channelType: "FEED", channelId: CHANNEL_ID });

    const readByA = nextEvent(a, CONNECTION_EVENTS.channelUnreadChanged);
    const bHearsRead = heard(b);
    await publisher.publish(
      CONNECTIONS_BRIDGE_CHANNEL,
      connectionsBridgeMessage({
        type: "channel_read",
        payload: { channelType: "FEED", channelId: CHANNEL_ID, userId: partyA.userId },
      }),
    );
    expect(await readByA).toEqual({ channelType: "FEED", channelId: CHANNEL_ID });
    expect(await bHearsRead).toBe(false);
  });
});
