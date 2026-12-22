// Phòng thảo luận trên hai tiến trình Realtime, PostgreSQL và Redis thật (T-070: N03, QT1, QT5,
// QT11, QT12; TC-11, TC-12 của 06-phien-ghep-doi-test-cases.md).
import { randomUUID } from "node:crypto";

import {
  DROP_EVENTS,
  DROP_NAMESPACE,
  DROP_ROOM_OUTCOME_CHANNEL,
  USER_SUSPENDED_CHANNEL,
  decideDropOutcome,
  dropPresenceKey,
  dropRoomOutcomeMessage,
  isDropRoomDue,
  savedConnectionExpiresAt,
  userSuspendedMessage,
  type DropMessagePayload,
  type DropRoomOutcomePayload,
  type DropRoomState,
} from "@ud-nexus/core";
import { insertDropUserMessage, resolveDropRoom } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { HANDSHAKE_ERROR } from "../session-auth";
import {
  DISCUSSION_MS,
  collect,
  connectDrop,
  createDropFixtures,
  emit,
  join,
  send,
  silence,
  type DropFixtures,
  type Person,
  type PersonOptions,
  type RoomOptions,
} from "../testing/drop-room";
import {
  connect,
  connectOutcome,
  createSession,
  disconnectAll,
  nextEvent,
  startNode,
  stopNode,
  waitForAdapterSubscribers,
  type RunningNode,
} from "../testing/harness";

const DROP_ADAPTER_CHANNEL = "socket.io-request#/drop#";

let db: TestDatabase;
let nodeA: RunningNode;
let nodeB: RunningNode;
let fixtures: DropFixtures;
let universityId: string;
let createPerson: DropFixtures["createPerson"];
let createRoom: DropFixtures["createRoom"];

beforeAll(async () => {
  db = await createTestDatabase("it_t070_rt");
  fixtures = await createDropFixtures(db.prisma);
  ({ universityId, createPerson, createRoom } = fixtures);
  nodeA = await startNode(db.prisma);
  nodeB = await startNode(db.prisma);
  await waitForAdapterSubscribers(nodeA.redis[0]!, 2, DROP_ADAPTER_CHANNEL);
}, 120_000);

afterEach(disconnectAll);

afterAll(async () => {
  await stopNode(nodeA);
  await stopNode(nodeB);
  await db?.drop();
});

/** Hai người đã vào phòng, A ở tiến trình A và B ở tiến trình B. */
async function openRoom(options: RoomOptions = {}, second: PersonOptions = {}) {
  const alice = await createPerson();
  const bob = await createPerson(second);
  const room = await createRoom([alice, bob], options);
  const a = await connectDrop(nodeA, alice);
  const b = await connectDrop(nodeB, bob);
  await join(a, room.roomId);
  await join(b, room.roomId);
  return { alice, bob, a, b, ...room };
}

const messageCount = (roomId: string) => db.prisma.dropMessage.count({ where: { roomId } });

describe("bắt tay namespace /drop (WS-01, QT1)", () => {
  it.each([
    ["không có cookie", undefined],
    ["phiên đã đăng xuất", { revokedAt: new Date() }],
    ["tài khoản bị khóa", { accountStatus: "SUSPENDED" }],
  ])("từ chối %s", async (_name, overrides) => {
    const token =
      overrides === undefined ? undefined : (await createSession(db.prisma, overrides)).token;
    const socket = connect(nodeA, { token, namespace: DROP_NAMESPACE });
    expect(await connectOutcome(socket)).toBe(HANDSHAKE_ERROR.unauthenticated);
  });
});

describe("join_room (WS-01, WS-02)", () => {
  it("thành viên nhận trạng thái như API-50 và room_state, không có danh tính (QT5)", async () => {
    const alice = await createPerson();
    const bob = await createPerson();
    const { roomId, discussionEndsAt } = await createRoom([alice, bob]);
    const socket = await connectDrop(nodeA, alice);
    const stateEvent = nextEvent<DropRoomState>(socket, DROP_EVENTS.roomState);

    const detail = await join(socket, roomId);

    expect(detail).toMatchObject({
      roomId,
      kind: "ONE_ON_ONE",
      status: "DISCUSSING",
      phaseEndsAt: discussionEndsAt.toISOString(),
      me: { alias: "Cú Công nghệ", side: "SOLO", isDecider: true },
      participants: [
        { alias: "Cú Công nghệ", side: "SOLO", online: true },
        { alias: "Sáo Kinh doanh", side: "SOLO", online: false },
      ],
      teamIntro: null,
      candidateStatement: "Nhận định của người thứ 2",
      messages: [],
      pinnedMessageIds: [],
    });
    const state = await stateEvent;
    expect(state.filterReasons).toEqual([]);

    const text = JSON.stringify([detail, state]);
    const users = await db.prisma.user.findMany({
      where: { id: { in: [alice.userId, bob.userId] } },
    });
    for (const user of users) {
      for (const secret of [user.id, user.email, user.fullName, universityId]) {
        expect(text).not.toContain(secret);
      }
    }
    expect(text).not.toContain("Việt - Hàn");
  });

  it("người ngoài phòng, phòng không tồn tại và người đã rời đều nhận NOT_FOUND", async () => {
    const alice = await createPerson();
    const left = await createPerson();
    const outsider = await createPerson();
    const { roomId } = await createRoom([alice, left], { leftIndex: 1 });
    const intruder = await connectDrop(nodeA, outsider);
    const gone = await connectDrop(nodeA, left);
    const member = await connectDrop(nodeB, alice);
    await join(member, roomId);
    const leaked = collect(intruder, DROP_EVENTS.messageCreated);

    expect(await join(intruder, roomId)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await join(intruder, randomUUID())).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await join(gone, roomId)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await send(member, roomId, "chỉ người trong phòng thấy")).toHaveProperty("messageId");
    await silence();
    expect(leaked).toEqual([]);
  });

  it("thân sai trả VALIDATION_ERROR kèm gợi ý", async () => {
    const socket = await connectDrop(nodeA, await createPerson());
    for (const body of [{ roomId: "phong-1" }, {}, undefined]) {
      const reply = await emit(socket, DROP_EVENTS.joinRoom, body);
      expect(reply).toMatchObject({ errorCode: "VALIDATION_ERROR" });
      expect(reply.hint).toBeTruthy();
      expect(reply.correlationId).toBeTruthy();
    }
  });

  it("tải lại nhận đủ tin đã gửi, trừ tin đang tạm ẩn (QT11)", async () => {
    const { a, alice, roomId } = await openRoom();
    const first = await send(a, roomId, "tin còn hiện");
    await db.prisma.dropMessage.create({
      data: {
        roomId,
        kind: "SYSTEM_NOTICE",
        body: "tin bị ẩn",
        isHidden: true,
        purgeAfter: new Date(Date.now() + 1000),
      },
    });

    const detail = await join(await connectDrop(nodeB, alice), roomId);

    expect(detail.messages).toEqual([
      expect.objectContaining({ messageId: first.messageId, text: "tin còn hiện" }),
    ]);
  });
});

describe("trạng thái trực tuyến", () => {
  it("cập nhật room_state khi người kia vào và rời, ở hai tiến trình", async () => {
    const alice = await createPerson();
    const bob = await createPerson();
    const { roomId, participantIds } = await createRoom([alice, bob]);
    const a = await connectDrop(nodeA, alice);
    await join(a, roomId);
    const bobOnline = (online: boolean) =>
      nextEvent<DropRoomState>(
        a,
        DROP_EVENTS.roomState,
        (state) => state.participants[1]?.online === online,
      );

    const joined = bobOnline(true);
    const b = await connectDrop(nodeB, bob);
    await join(b, roomId);
    await joined;

    const gone = bobOnline(false);
    b.disconnect();
    await gone;
    expect(await nodeA.redis[0]!.exists(dropPresenceKey(participantIds[1]!))).toBe(0);
    expect(await nodeA.redis[0]!.ttl(dropPresenceKey(participantIds[0]!))).toBeGreaterThan(0);
  });

  it("còn một tab khác thì vẫn trực tuyến", async () => {
    const { bob, b, roomId, participantIds } = await openRoom();
    const secondTab = await connectDrop(nodeA, bob);
    await join(secondTab, roomId);

    secondTab.disconnect();
    await silence();

    expect(b.connected).toBe(true);
    expect(await nodeA.redis[0]!.exists(dropPresenceKey(participantIds[1]!))).toBe(1);
  });
});

describe("send_message (WS-04, WS-05)", () => {
  it("phát tin đã cắt khoảng trắng tới cả phòng, lưu kèm hạn xóa 90 ngày", async () => {
    const { a, b, roomId } = await openRoom();
    const received = nextEvent<DropMessagePayload>(b, DROP_EVENTS.messageCreated);

    const reply = await send(a, roomId, "  chào bạn  ");

    const message = await received;
    expect(message).toEqual({
      messageId: reply.messageId,
      alias: "Cú Công nghệ",
      kind: "USER",
      text: "chào bạn",
      createdAt: message.createdAt,
    });
    expect(new Date(message.createdAt).toISOString()).toBe(message.createdAt);
    const row = await db.prisma.dropMessage.findUniqueOrThrow({ where: { id: reply.messageId } });
    expect(row.body).toBe("chào bạn");
    expect(row.kind).toBe("USER");
    if (!row.participantId) throw new Error("Thiếu người gửi");
    expect(
      await insertDropUserMessage(db.prisma, {
        ...row,
        participantId: row.participantId,
        body: "tin gửi lại",
      }),
    ).toBe(false);
    expect(await db.prisma.dropMessage.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      body: row.body,
      createdAt: row.createdAt,
    });
    const ninetyDays = 90 * 24 * 60 * 60 * 1000;
    expect(row.purgeAfter.getTime() - row.createdAt.getTime()).toBe(ninetyDays);
  });

  it.each([
    ["rỗng", ""],
    ["toàn khoảng trắng", "   \n  "],
    ["dài 1001 ký tự", "a".repeat(1001)],
  ])("từ chối tin %s và không lưu", async (_name, text) => {
    const { a, roomId } = await openRoom();
    expect(await send(a, roomId, text)).toMatchObject({ errorCode: "VALIDATION_ERROR" });
    expect(await messageCount(roomId)).toBe(0);
  });

  it("nhận tin đúng 1000 ký tự", async () => {
    const { a, roomId } = await openRoom();
    expect(await send(a, roomId, "ă".repeat(1000))).toHaveProperty("messageId");
  });

  it("chặn thông tin liên hệ, đánh dấu đoạn vi phạm và không chuyển cho người kia", async () => {
    const { a, b, roomId } = await openRoom();
    const leaked = collect(b, DROP_EVENTS.messageCreated);

    const reply = await send(a, roomId, "liên hệ mình 0912345678 nhé");

    expect(reply).toMatchObject({
      errorCode: "CONTENT_FILTERED",
      details: { segments: [{ kind: "PHONE", excerpt: "0912345678" }] },
    });
    await silence();
    expect(leaked).toEqual([]);
    expect(await messageCount(roomId)).toBe(0);
    // Tin bị lọc không tính vào giới hạn 1 tin/giây: sửa rồi gửi ngay được.
    expect(await send(a, roomId, "liên hệ sau nhé")).toHaveProperty("messageId");
  });

  it("giới hạn 1 tin/giây mỗi người, người khác không bị ảnh hưởng", async () => {
    const { a, b, roomId } = await openRoom();

    expect(await send(a, roomId, "một")).toHaveProperty("messageId");
    expect(await send(a, roomId, "hai")).toMatchObject({
      errorCode: "RATE_LIMITED",
      details: { retryAfterSeconds: 1 },
    });
    expect(await send(b, roomId, "của người kia")).toHaveProperty("messageId");
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    expect(await send(a, roomId, "hai")).toHaveProperty("messageId");
    expect(await messageCount(roomId)).toBe(3);
  });

  it("UUID khác kiểu chữ vẫn vào cùng kênh và gửi lại cùng một tin (WS-01, WS-04, WS-05)", async () => {
    const { a, b, roomId } = await openRoom();
    await join(b, roomId.toUpperCase());
    const received = collect<DropMessagePayload>(b, DROP_EVENTS.messageCreated);
    const clientMsgId = randomUUID();
    const first = await send(a, roomId, "chỉ một tin", clientMsgId);
    expect(first).toHaveProperty("messageId");
    // Đợi qua giới hạn 1 tin/giây để lỗi khóa chống trùng thực sự tạo ra bản ghi thứ hai.
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    const retry = await send(a, roomId.toUpperCase(), "chỉ một tin", clientMsgId.toUpperCase());
    expect(retry).toEqual(first);
    await silence();
    expect(received.map((message) => message.messageId)).toEqual([first.messageId]);
    expect(await messageCount(roomId)).toBe(1);
  });

  it("gửi lại cùng clientMsgId trả messageId cũ, không nhân bản và không phát lại", async () => {
    const { a, b, roomId } = await openRoom();
    const received = collect(b, DROP_EVENTS.messageCreated);
    const clientMsgId = randomUUID();

    const first = await send(a, roomId, "chỉ một lần", clientMsgId);
    const again = await send(a, roomId, "chỉ một lần", clientMsgId);

    expect(again).toEqual({ messageId: first.messageId });
    await silence();
    expect(received).toHaveLength(1);
    expect(await messageCount(roomId)).toBe(1);
  });

  it("hai lần gửi đồng thời cùng clientMsgId đều nhận messageId cũ, lưu và phát một lần (WS-04)", async () => {
    const { a, b, roomId } = await openRoom();
    const received = collect<DropMessagePayload>(b, DROP_EVENTS.messageCreated);
    const clientMsgId = randomUUID();

    const replies = await Promise.all([
      send(a, roomId, "bấm đúp", clientMsgId),
      send(a, roomId, "bấm đúp", clientMsgId),
    ]);

    expect(replies[0].messageId).toEqual(expect.any(String));
    expect(replies[1]).toEqual(replies[0]);
    await silence();
    expect(received.map((message) => message.messageId)).toEqual([replies[0].messageId]);
    expect(await messageCount(roomId)).toBe(1);
  });

  it("gửi đồng thời từ hai tiến trình cùng clientMsgId cũng chỉ ra một tin", async () => {
    const { a, alice, roomId } = await openRoom();
    const sameUserOnB = await connectDrop(nodeB, alice);
    const clientMsgId = randomUUID();

    const replies = await Promise.all([
      send(a, roomId, "hai tab", clientMsgId),
      send(sameUserOnB, roomId, "hai tab", clientMsgId),
    ]);

    expect(replies[0].messageId).toEqual(expect.any(String));
    expect(replies[1]).toEqual(replies[0]);
    expect(await messageCount(roomId)).toBe(1);
  });

  it("người ngoài phòng không gửi được", async () => {
    const { roomId } = await openRoom();
    const outsider = await connectDrop(nodeA, await createPerson());
    expect(await send(outsider, roomId, "chen ngang")).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await messageCount(roomId)).toBe(0);
  });

  it.each([
    ["đã hết 8 phút", { openedAt: new Date(Date.now() - DISCUSSION_MS - 1_000) }, "CHOOSING"],
    ["đã đóng theo đồng hồ", { openedAt: new Date(Date.now() - 3_600_000) }, "CLOSED"],
    ["đã kết thúc sớm", { status: "ENDED_EARLY" }, "ENDED_EARLY"],
    ["đang chọn", { status: "CHOOSING" }, "CHOOSING"],
  ])("phòng %s: vào xem được nhưng không gửi được", async (_name, options, status) => {
    const { a, alice, roomId } = await openRoom(options);
    expect(await send(a, roomId, "muộn rồi")).toMatchObject({ errorCode: "CONFLICT" });
    expect(await join(await connectDrop(nodeB, alice), roomId)).toMatchObject({ status });
    expect(await messageCount(roomId)).toBe(0);
  });

  it("gửi lại tin đã lưu sau khi hết giờ vẫn nhận messageId", async () => {
    const { a, roomId } = await openRoom();
    const clientMsgId = randomUUID();
    const first = await send(a, roomId, "kịp giờ", clientMsgId);
    await db.prisma.dropRoom.update({
      where: { id: roomId },
      data: { discussionEndsAt: new Date(Date.now() - 1) },
    });
    expect(await send(a, roomId, "kịp giờ", clientMsgId)).toEqual({ messageId: first.messageId });
  });

  it.each([
    [
      "đang bị hạn chế ẩn danh",
      { anonRestrictedUntil: new Date(Date.now() + 3_600_000) },
      "ANON_RESTRICTED",
    ],
    ["chưa chấp thuận CHAT_HISTORY", { consentVersion: null }, "CONSENT_REQUIRED"],
    ["chỉ chấp thuận bản điều khoản cũ", { consentVersion: "2025.01" }, "CONSENT_REQUIRED"],
    ["đã rút chấp thuận", { consentWithdrawn: true }, "CONSENT_REQUIRED"],
  ])("người %s bị từ chối (QT11, QT12)", async (_name, options, errorCode) => {
    const { b, roomId } = await openRoom({}, options);
    expect(await send(b, roomId, "xin chào")).toMatchObject({ errorCode });
    expect(await messageCount(roomId)).toBe(0);
  });

  it("hạn chế ẩn danh đã hết hạn thì gửi được", async () => {
    const { b, roomId } = await openRoom({}, { anonRestrictedUntil: new Date(Date.now() - 1) });
    expect(await send(b, roomId, "xin chào")).toHaveProperty("messageId");
  });
});

describe("phiên mất hiệu lực giữa chừng (guard T-029)", () => {
  it.each([
    [
      "đăng xuất",
      (person: Person) =>
        db.prisma.authSession.update({
          where: { id: person.sessionId },
          data: { revokedAt: new Date(), revokedReason: "LOGOUT" },
        }),
    ],
    [
      "khóa tài khoản",
      (person: Person) =>
        db.prisma.user.update({
          where: { id: person.userId },
          data: { accountStatus: "SUSPENDED" },
        }),
    ],
  ])("sau khi %s, sự kiện kế tiếp bị từ chối và socket bị ngắt", async (_name, revoke) => {
    const { a, alice, roomId } = await openRoom();
    await revoke(alice);
    const disconnected = nextEvent<string>(a, "disconnect");

    expect(await send(a, roomId, "còn gửi được không")).toMatchObject({
      errorCode: "UNAUTHENTICATED",
    });
    expect(await disconnected).toBe("io server disconnect");
    expect(await messageCount(roomId)).toBe(0);
  });

  it("tin user:suspended ngắt ngay mọi socket của người bị khóa ở cả hai tiến trình (WS-01, QT1)", async () => {
    const { a, b, alice, roomId } = await openRoom();
    const sameUserOnB = await connectDrop(nodeB, alice);
    await join(sameUserOnB, roomId);
    const rootOnB = connect(nodeB, { token: alice.token });
    expect(await connectOutcome(rootOnB)).toBe("connected");
    const received = [a, sameUserOnB].map((socket) =>
      collect<DropMessagePayload>(socket, DROP_EVENTS.messageCreated),
    );
    const disconnects = [a, sameUserOnB, rootOnB].map((socket) =>
      nextEvent<string>(socket, "disconnect"),
    );

    // Không gọi recheckSessions: chỉ tin Pub/Sub mới ngắt được trong thời gian chờ của test.
    await db.prisma.user.update({
      where: { id: alice.userId },
      data: { accountStatus: "SUSPENDED" },
    });
    await nodeA.redis[0]!.publish(USER_SUSPENDED_CHANNEL, userSuspendedMessage(alice.userId));

    expect(await Promise.all(disconnects)).toEqual(Array(3).fill("io server disconnect"));
    expect(await send(b, roomId, "còn ai nghe không")).toHaveProperty("messageId");
    await silence();
    expect(received.flat()).toEqual([]);
    expect(b.connected).toBe(true);
  });

  it("tin user:suspended sai định dạng hoặc của người khác không ngắt ai", async () => {
    const { a, b } = await openRoom();
    const publisher = nodeA.redis[0]!;
    await publisher.publish(USER_SUSPENDED_CHANNEL, "không phải JSON");
    await publisher.publish(USER_SUSPENDED_CHANNEL, userSuspendedMessage(randomUUID()));
    await silence();
    expect([a.connected, b.connected]).toEqual([true, true]);
  });

  it("lượt kiểm lại định kỳ cũng ngắt socket của namespace /drop", async () => {
    const { a, b, alice } = await openRoom();
    await db.prisma.authSession.update({
      where: { id: alice.sessionId },
      data: { revokedAt: new Date(), revokedReason: "LOGOUT" },
    });
    const disconnected = nextEvent<string>(a, "disconnect");

    await nodeA.server.recheckSessions();

    expect(await disconnected).toBe("io server disconnect");
    expect(b.connected).toBe(true);
  });
});

describe("đồng hồ theo giờ máy chủ (WS-03)", () => {
  it("sync_time trả giờ của máy chủ và số giây còn lại, không tin giờ máy khách", async () => {
    const alice = await createPerson();
    const bob = await createPerson();
    const openedAt = new Date();
    const { roomId, discussionEndsAt } = await createRoom([alice, bob], { openedAt });
    const serverNow = new Date(openedAt.getTime() + 100_000);
    const node = await startNode(db.prisma, { now: () => serverNow });
    try {
      const socket = await connectDrop(node, alice);
      const event = nextEvent(socket, DROP_EVENTS.serverTime);
      const expected = {
        serverTime: serverNow.toISOString(),
        phaseEndsAt: discussionEndsAt.toISOString(),
        remainingSeconds: 380,
      };

      expect(await emit(socket, DROP_EVENTS.syncTime, { roomId })).toEqual(expected);
      expect(await event).toEqual(expected);
      expect(
        await emit(socket, DROP_EVENTS.syncTime, { roomId, clientTime: "2020-01-01T00:00:00Z" }),
      ).toMatchObject({ errorCode: "VALIDATION_ERROR" });
      const outsider = await connectDrop(node, await createPerson());
      expect(await emit(outsider, DROP_EVENTS.syncTime, { roomId })).toMatchObject({
        errorCode: "NOT_FOUND",
      });
    } finally {
      disconnectAll();
      await stopNode(node);
    }
  });

  it("tự phát server_time theo chu kỳ cho phòng còn mở, không phát cho phòng đã đóng", async () => {
    const node = await startNode(db.prisma, { timeSyncIntervalMs: 100 });
    try {
      const open = await createPerson();
      const closed = await createPerson();
      const openRoomId = (await createRoom([open, await createPerson()])).roomId;
      const closedRoomId = (await createRoom([closed, await createPerson()], { status: "CLOSED" }))
        .roomId;
      const openSocket = await connectDrop(node, open);
      const closedSocket = await connectDrop(node, closed);
      await join(openSocket, openRoomId);
      await join(closedSocket, closedRoomId);
      const silent = collect(closedSocket, DROP_EVENTS.serverTime);

      const tick = await nextEvent<{ remainingSeconds: number }>(
        openSocket,
        DROP_EVENTS.serverTime,
      );
      await silence();

      expect(tick.remainingSeconds).toBeGreaterThan(470);
      expect(silent).toEqual([]);
    } finally {
      disconnectAll();
      await stopNode(node);
    }
  });
});

describe("submit_choice và room_outcome (WS-10, WS-11, TC-16 → TC-19)", () => {
  /** Phòng đang ở giai đoạn chọn: thảo luận đã hết 10 giây trước. */
  const choosing = () => ({ openedAt: new Date(Date.now() - DISCUSSION_MS - 10_000) });
  const choose = (socket: Parameters<typeof emit>[0], roomId: string, choice: string) =>
    emit(socket, DROP_EVENTS.submitChoice, { roomId, choice });
  /** Mô phỏng Worker: chốt tại choice_ends_at rồi báo qua Redis như Worker thật. */
  async function finalize(roomId: string) {
    const room = await db.prisma.dropRoom.findUniqueOrThrow({ where: { id: roomId } });
    await resolveDropRoom(
      db.prisma,
      { roomId, now: room.choiceEndsAt },
      {
        isDue: isDropRoomDue,
        decide: decideDropOutcome,
        savedConnectionExpiresAt,
      },
    );
    await nodeA.redis[0]!.publish(DROP_ROOM_OUTCOME_CHANNEL, dropRoomOutcomeMessage(roomId));
  }

  it("ack chỉ có accepted, đổi được lựa chọn và không phát gì cho bên kia", async () => {
    const { alice, a, b, roomId } = await openRoom(choosing());
    await silence(); // room_state do lượt vào phòng đã phát xong
    const seenByPeer: string[] = [];
    // server_time phát định kỳ cho mọi phòng còn mở (WS-03), không phải do lượt chọn gây ra.
    b.onAny((event: string) => {
      if (event !== DROP_EVENTS.serverTime) seenByPeer.push(event);
    });

    expect(await choose(a, roomId, "REVEAL")).toEqual({ accepted: true });
    expect(await choose(a, roomId, "SAVE_CONNECTION")).toEqual({ accepted: true });
    await silence();

    expect(seenByPeer).toEqual([]);
    const rows = await db.prisma.dropRevealChoice.findMany({ where: { roomId } });
    expect(rows.map((r) => r.choice)).toEqual(["SAVE_CONNECTION"]);
    void alice;
  });

  it("từ chối: đang thảo luận, thân sai, người ngoài phòng", async () => {
    const early = await openRoom();
    expect(await choose(early.a, early.roomId, "REVEAL")).toMatchObject({
      errorCode: "CHOICE_WINDOW_CLOSED",
    });
    const room = await openRoom(choosing());
    expect(
      await emit(room.a, DROP_EVENTS.submitChoice, { roomId: room.roomId, choice: "X" }),
    ).toMatchObject({
      errorCode: "VALIDATION_ERROR",
    });
    const outsider = await connectDrop(nodeA, await createPerson());
    expect(await choose(outsider, room.roomId, "REVEAL")).toMatchObject({ errorCode: "NOT_FOUND" });
  });

  it("thành viên thường của đội nhận FORBIDDEN", async () => {
    const [leader, candidate, mate] = [
      await createPerson(),
      await createPerson(),
      await createPerson(),
    ];
    const { roomId } = await createRoom([leader, candidate, mate], {
      ...choosing(),
      kind: "TEAM_CANDIDATE",
    });
    const socket = await connectDrop(nodeA, mate);
    await join(socket, roomId);
    expect(await choose(socket, roomId, "REVEAL")).toMatchObject({ errorCode: "FORBIDDEN" });
  });

  it("sau khi Worker chốt TEAM_FORMED, mỗi người ở mỗi tiến trình nhận room_outcome của riêng mình", async () => {
    const { alice, bob, a, b, roomId } = await openRoom(choosing());
    await choose(a, roomId, "REVEAL");
    await choose(b, roomId, "REVEAL");
    const forA = nextEvent<DropRoomOutcomePayload>(a, DROP_EVENTS.roomOutcome);
    const forB = nextEvent<DropRoomOutcomePayload>(b, DROP_EVENTS.roomOutcome);

    await finalize(roomId);

    const [eventA, eventB] = await Promise.all([forA, forB]);
    expect(eventA.outcome).toBe("TEAM_FORMED");
    expect(eventA.revealedMembers?.map((m) => m.userId)).toEqual([bob.userId]);
    expect(eventB.revealedMembers?.map((m) => m.userId)).toEqual([alice.userId]);
    expect(eventA.teamId).toBe(eventB.teamId);
    expect(JSON.stringify([eventA, eventB])).not.toContain("@");
  });

  it("CONNECTION_SAVED phát room_outcome kèm savedConnectionId, không lộ danh tính (WS-11)", async () => {
    const { alice, bob, a, b, roomId } = await openRoom(choosing());
    await choose(a, roomId, "REVEAL");
    await choose(b, roomId, "SAVE_CONNECTION");
    const forA = nextEvent<DropRoomOutcomePayload>(a, DROP_EVENTS.roomOutcome);

    await finalize(roomId);
    const eventA = await forA;

    expect(eventA.outcome).toBe("CONNECTION_SAVED");
    expect(eventA.teamId).toBeNull();
    expect(eventA.savedConnectionId).toBeTruthy();
    expect(eventA.takeawayCardId).toBeTruthy();
    expect(eventA.revealedMembers).toBeUndefined();
    const raw = JSON.stringify(eventA);
    expect(raw).not.toContain(bob.userId);
    expect(raw).not.toContain(alice.userId);
    expect(raw).not.toContain("@");
  });

  it("tin drop:room-outcome sai định dạng bị bỏ qua", async () => {
    const { a, roomId } = await openRoom(choosing());
    const received = collect<DropRoomOutcomePayload>(a, DROP_EVENTS.roomOutcome);
    await nodeA.redis[0]!.publish(DROP_ROOM_OUTCOME_CHANNEL, "không phải JSON");
    await nodeA.redis[0]!.publish(DROP_ROOM_OUTCOME_CHANNEL, dropRoomOutcomeMessage(roomId));
    await silence();
    expect(received).toEqual([]);
  });
});
