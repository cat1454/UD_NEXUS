// Adapter FEED trên PostgreSQL và Redis thật, qua Socket.IO thật: hai bên nhận tin, người ngoài không vào
// được, kênh hết hạn không gửi được nhưng còn cửa sổ 24 giờ thì vào chỉ đọc (WS-13, WS-14, WS-16).
import {
  CONNECTIONS_BRIDGE_CHANNEL,
  CONNECTIONS_NAMESPACE,
  CONNECTION_EVENTS,
  CONSENT_POLICY_VERSION,
  channelWindow,
  connectionsBridgeMessage,
  feedChannelStatusPayload,
  type ChannelMessageCreatedPayload,
  type ChannelStatusChangedPayload,
} from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  EVENT_TIMEOUT_MS,
  HOUR_MS,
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
import { createFeedChannelAdapter } from "./feed-adapter";

const START = new Date();
let now = START;
let db: TestDatabase;
let node: RunningNode;
let redis: Redis;
type Actor = Awaited<ReturnType<typeof createSession>>;
let poster: Actor;
let commenter: Actor;
let outsider: Actor;
let counter = 0;
const rateKey = (userId: string) => "rate_limit:feed_channel_message:user:" + userId;

beforeAll(async () => {
  db = await createTestDatabase("it_t104_feed_rt");
  [poster, commenter, outsider] = [
    await createSession(db.prisma),
    await createSession(db.prisma),
    await createSession(db.prisma),
  ] as [Actor, Actor, Actor];
  await db.prisma.consentRecord.createMany({
    data: [poster, commenter].map((actor) => ({
      userId: actor.userId,
      purpose: "CHAT_HISTORY",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: START,
    })),
  });
  redis = new Redis(readRedisUrlForTest());
  node = await startNode(db.prisma, {
    now: () => now,
    connectionAdapters: createAdapterRegistry([createFeedChannelAdapter(db.prisma, redis)]),
  });
}, 120000);
afterEach(async () => {
  disconnectAll();
  now = START;
  await redis.del(...[poster, commenter].map((a) => rateKey(a.userId)));
  await db.prisma.user.updateMany({ data: { accountStatus: "ACTIVE", anonRestrictedUntil: null } });
});
afterAll(async () => {
  await stopNode(node);
  await redis?.quit();
  await db?.drop();
});

/** Kênh FEED giữa poster và commenter ở trạng thái `status`, mở lúc `openedAt` (bí danh có sẵn). */
async function seedChannel(status: string, openedAt: Date = START) {
  counter += 1;
  const post = await db.prisma.feedPost.create({
    data: { authorId: poster.userId, body: "Ý tưởng" },
  });
  await db.prisma.feedAlias.createMany({
    data: [
      { postId: post.id, userId: poster.userId, alias: `Chủ bài ${counter}` },
      { postId: post.id, userId: commenter.userId, alias: `Người góp ý ${counter}` },
    ],
  });
  const comment = await db.prisma.feedComment.create({
    data: { postId: post.id, authorId: commenter.userId, directionTag: "RISK", body: "Góp ý" },
  });
  const isOpened = status !== "REQUESTED";
  const window = channelWindow(openedAt);
  return db.prisma.feedConnection.create({
    data: {
      postId: post.id,
      commentId: comment.id,
      posterId: poster.userId,
      commenterId: commenter.userId,
      requesterId: commenter.userId,
      status,
      requestExpiresAt: new Date(openedAt.getTime() + 72 * HOUR_MS),
      ...(isOpened ? { openedAt, ...window } : {}),
    },
  });
}

async function open(actor: Actor) {
  const socket = connect(node, { token: actor.token, namespace: CONNECTIONS_NAMESPACE });
  expect(await connectOutcome(socket)).toBe("connected");
  return socket;
}
type Client = Awaited<ReturnType<typeof open>>;
const join = (socket: Client, channelId: string) =>
  socket
    .timeout(EVENT_TIMEOUT_MS)
    .emitWithAck(CONNECTION_EVENTS.joinChannel, { channelType: "FEED", channelId }) as Promise<
    Record<string, unknown>
  >;
const send = (socket: Client, channelId: string, text: string, clientMsgId: string) =>
  socket.timeout(EVENT_TIMEOUT_MS).emitWithAck(CONNECTION_EVENTS.sendChannelMessage, {
    channelType: "FEED",
    channelId,
    clientMsgId,
    text,
  }) as Promise<Record<string, unknown>>;
const newClientMsgId = () => `01920000-0000-7000-8000-${String(100000000000 + ++counter)}`;

describe("adapter FEED", () => {
  it("keeps revealed channels writable only until expiry", async () => {
    const channel = await seedChannel("REVEALED");
    const a = await open(poster);
    expect(await join(a, channel.id)).toMatchObject({ isReadOnly: false, status: "REVEALED" });
    expect(await send(a, channel.id, "Xin chào", newClientMsgId())).toHaveProperty("messageId");
    const expired = await seedChannel("REVEALED", new Date(START.getTime() - 72 * HOUR_MS));
    expect(await join(a, expired.id)).toMatchObject({ isReadOnly: true, status: "REVEALED" });
    expect(await send(a, expired.id, "Quá hạn", newClientMsgId())).toMatchObject({
      errorCode: "CONNECTION_NOT_OPEN",
    });
  });

  it("delivers a message to both parties by alias, persists it and replays idempotently", async () => {
    const channel = await seedChannel("OPEN");
    const [a, b] = await Promise.all([open(poster), open(commenter)]);
    expect(await join(a, channel.id)).toMatchObject({ isReadOnly: false, status: "OPEN" });
    expect(await join(b, channel.id)).toMatchObject({ isReadOnly: false });
    const received = [
      nextEvent<ChannelMessageCreatedPayload>(a, CONNECTION_EVENTS.channelMessageCreated),
      nextEvent<ChannelMessageCreatedPayload>(b, CONNECTION_EVENTS.channelMessageCreated),
    ];
    const unread = nextEvent(b, CONNECTION_EVENTS.channelUnreadChanged);
    const clientMsgId = newClientMsgId();
    const ack = (await send(a, channel.id, "Xin chào bạn", clientMsgId)) as { messageId: string };
    // T-367: bên nhận (người bình luận) được báo số chưa đọc đổi, không kèm định danh.
    expect(await unread).toEqual({ channelType: "FEED", channelId: channel.id });
    for (const payload of await Promise.all(received)) {
      expect(payload).toMatchObject({
        channelType: "FEED",
        channelId: channel.id,
        text: "Xin chào bạn",
      });
      expect(payload.alias).toMatch(/^Chủ bài/);
      const raw = JSON.stringify(payload);
      expect(raw).not.toContain(poster.userId);
      expect(raw).not.toContain(commenter.userId);
    }
    const again = (await send(a, channel.id, "Xin chào bạn", clientMsgId)) as { messageId: string };
    expect(again.messageId).toBe(ack.messageId);
    expect(
      await db.prisma.feedConnectionMessage.count({ where: { connectionId: channel.id } }),
    ).toBe(1);
    const stored = await db.prisma.feedConnectionMessage.findFirstOrThrow({
      where: { connectionId: channel.id },
    });
    expect(stored.purgeAfter.getTime() - stored.createdAt.getTime()).toBe(90 * 24 * HOUR_MS);
  });

  it("tells both parties about the reveal without any identity, also after reconnecting (T-125)", async () => {
    const channel = await seedChannel("OPEN");
    const users = await db.prisma.user.findMany({
      where: { id: { in: [poster.userId, commenter.userId] } },
      select: { id: true, fullName: true, email: true },
    });
    const secrets = users.flatMap((user) => [user.id, user.fullName, user.email]);
    expect(secrets).toHaveLength(6);
    const statusKeys = [
      "channelId",
      "channelType",
      "choiceDeadlineAt",
      "expiresAt",
      "revealed",
      "status",
    ];
    const [a, b] = await Promise.all([open(poster), open(commenter)]);
    await Promise.all([join(a, channel.id), join(b, channel.id)]);
    const received = [a, b].map((socket) =>
      nextEvent<ChannelStatusChangedPayload>(socket, CONNECTION_EVENTS.channelStatusChanged),
    );
    // Như API-66 khi bên thứ hai đồng ý: lưu xong rồi phát WS-16 qua cầu Redis.
    const revealed = await db.prisma.feedConnection.update({
      where: { id: channel.id },
      data: {
        status: "REVEALED",
        revealByPoster: true,
        revealByCommenter: true,
        revealedAt: now,
      },
    });
    await redis.publish(
      CONNECTIONS_BRIDGE_CHANNEL,
      connectionsBridgeMessage({
        type: "channel_status_changed",
        payload: feedChannelStatusPayload(revealed, now),
      }),
    );
    for (const payload of await Promise.all(received)) {
      expect(payload).toMatchObject({ channelId: channel.id, status: "REVEALED", revealed: true });
      expect(Object.keys(payload).sort()).toEqual(statusKeys);
      for (const secret of secrets) expect(JSON.stringify(payload)).not.toContain(secret);
    }

    b.disconnect();
    const again = await open(commenter);
    const ack = await join(again, channel.id);
    expect(ack).toMatchObject({ status: "REVEALED", revealed: true });
    expect(Object.keys(ack).sort()).toEqual([...statusKeys, "isReadOnly"].sort());
    for (const secret of secrets) expect(JSON.stringify(ack)).not.toContain(secret);
  });

  it("filters personal info and validates the text", async () => {
    const channel = await seedChannel("OPEN");
    const a = await open(poster);
    expect(await send(a, channel.id, "gọi 0905123456", newClientMsgId())).toMatchObject({
      errorCode: "CONTENT_FILTERED",
    });
    expect(await send(a, channel.id, "   ", newClientMsgId())).toMatchObject({
      errorCode: "VALIDATION_ERROR",
    });
  });

  it("keeps outsiders, pending requests and blocked pairs out", async () => {
    const channel = await seedChannel("OPEN");
    const out = await open(outsider);
    expect(await join(out, channel.id)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await send(out, channel.id, "Xen vào", newClientMsgId())).toMatchObject({
      errorCode: "NOT_FOUND",
    });
    const pending = await seedChannel("REQUESTED");
    const a = await open(poster);
    expect(await join(a, pending.id)).toMatchObject({ errorCode: "NOT_FOUND" });
    await db.prisma.aliasBlock.create({
      data: {
        blockerId: commenter.userId,
        blockedUserId: poster.userId,
        contextType: "FEED_POST",
        contextId: channel.postId,
        alias: "x",
      },
    });
    expect(await join(a, channel.id)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await send(a, channel.id, "Còn đó không", newClientMsgId())).toMatchObject({
      errorCode: "ALIAS_BLOCKED",
    });
    await db.prisma.aliasBlock.deleteMany({});
  });

  it("refuses sending once the 72 hours are over but joins read-only within the 24-hour window", async () => {
    // Mở cách đây 73 giờ: kênh vừa hết hạn 1 giờ, còn 23 giờ để chọn Xem danh tính.
    const channel = await seedChannel("OPEN", new Date(START.getTime() - 73 * HOUR_MS));
    const a = await open(poster);
    expect(await join(a, channel.id)).toMatchObject({ isReadOnly: true, status: "EXPIRED" });
    expect(await send(a, channel.id, "Quá hạn", newClientMsgId())).toMatchObject({
      errorCode: "CONNECTION_NOT_OPEN",
    });
    const received = nextEvent<ChannelStatusChangedPayload>(
      a,
      CONNECTION_EVENTS.channelStatusChanged,
    );
    await redis.publish(
      CONNECTIONS_BRIDGE_CHANNEL,
      connectionsBridgeMessage({
        type: "channel_status_changed",
        payload: feedChannelStatusPayload({ ...channel, status: "REVEALED" }, now),
      }),
    );
    expect(await received).toMatchObject({ status: "REVEALED", revealed: true });
    // Quá 96 giờ: hết cả cửa sổ chọn nên không còn vào được.
    const over = await seedChannel("OPEN", new Date(START.getTime() - 97 * HOUR_MS));
    expect(await join(a, over.id)).toMatchObject({ errorCode: "NOT_FOUND" });
  });

  it("refuses restricted accounts and closed channels", async () => {
    const channel = await seedChannel("OPEN");
    const a = await open(poster);
    await db.prisma.user.update({
      where: { id: poster.userId },
      data: {
        accountStatus: "ANON_RESTRICTED",
        anonRestrictedUntil: new Date(now.getTime() + HOUR_MS),
      },
    });
    expect(await send(a, channel.id, "Đang bị hạn chế", newClientMsgId())).toMatchObject({
      errorCode: "ANON_RESTRICTED",
    });
    await db.prisma.user.update({
      where: { id: poster.userId },
      data: { accountStatus: "ACTIVE", anonRestrictedUntil: null },
    });
    await db.prisma.feedConnection.update({
      where: { id: channel.id },
      data: { status: "CLOSED" },
    });
    expect(await send(a, channel.id, "Đã đóng", newClientMsgId())).toMatchObject({
      errorCode: "CONNECTION_NOT_OPEN",
    });
    expect(await join(a, channel.id)).toMatchObject({ errorCode: "NOT_FOUND" });
  });

  it("shares one per-account message counter with API-65 over Redis", async () => {
    const channel = await seedChannel("OPEN");
    const a = await open(poster);
    await redis.del(rateKey(poster.userId));
    expect(await send(a, channel.id, "Tin một", newClientMsgId())).toHaveProperty("messageId");
    expect(await send(a, channel.id, "Tin hai", newClientMsgId())).toMatchObject({
      errorCode: "RATE_LIMITED",
    });
    // API-65 (Web) giữ cùng khóa này khi gửi qua HTTP.
    await redis.del(rateKey(poster.userId));
    await redis.set(rateKey(poster.userId), "1", "PX", 1000);
    expect(await send(a, channel.id, "Tin ba", newClientMsgId())).toMatchObject({
      errorCode: "RATE_LIMITED",
    });
    expect(
      await db.prisma.feedConnectionMessage.count({ where: { connectionId: channel.id } }),
    ).toBe(1);
  });

  it("pauses the channel (read-only) while the post is hidden by reports", async () => {
    const channel = await seedChannel("OPEN");
    await db.prisma.feedPost.update({
      where: { id: channel.postId },
      data: { status: "AUTO_HIDDEN" },
    });
    const a = await open(poster);
    expect(await join(a, channel.id)).toMatchObject({ isReadOnly: true, status: "OPEN" });
    expect(await send(a, channel.id, "Đang ẩn", newClientMsgId())).toMatchObject({
      errorCode: "CONNECTION_NOT_OPEN",
    });
    await db.prisma.feedPost.update({ where: { id: channel.postId }, data: { status: "VISIBLE" } });
    expect(await send(a, channel.id, "Đã hiện lại", newClientMsgId())).toHaveProperty("messageId");
  });
});
