// Phòng thảo luận trên hai tiến trình Realtime, PostgreSQL và Redis thật (T-070: N03, QT1, QT5,
// QT11, QT12; TC-11, TC-12 của 06-phien-ghep-doi-test-cases.md).
import { randomUUID } from "node:crypto";

import {
  CONSENT_POLICY_VERSION,
  DROP_EVENTS,
  DROP_NAMESPACE,
  USER_SUSPENDED_CHANNEL,
  dropPresenceKey,
  userSuspendedMessage,
  type DropMessagePayload,
  type DropRoomDetail,
  type DropRoomState,
  type SocketErrorBody,
} from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import type { Socket as ClientSocket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { HANDSHAKE_ERROR } from "../session-auth";
import {
  EVENT_TIMEOUT_MS,
  connect,
  connectOutcome,
  createSession,
  disconnectAll,
  nextEvent,
  startNode,
  stopNode,
  waitForAdapterSubscribers,
  type RunningNode,
  type SessionOverrides,
} from "../testing/harness";

const DISCUSSION_MS = 8 * 60_000;
const CHOICE_MS = 90_000;
const DROP_ADAPTER_CHANNEL = "socket.io-request#/drop#";
/** Đủ để một sự kiện thừa (nếu có) tới nơi trước khi khẳng định là không nhận được. */
const SILENCE_MS = 300;

let db: TestDatabase;
let nodeA: RunningNode;
let nodeB: RunningNode;
let universityId: string;
let competitionId: string;
let sessionCounter = 0;

beforeAll(async () => {
  db = await createTestDatabase("it_t070_rt");
  universityId = (
    await db.prisma.university.create({ data: { code: "VKU", name: "Trường ĐH Việt - Hàn" } })
  ).id;
  const owner = await createSession(db.prisma);
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId,
      name: "CLB Khởi nghiệp",
      unitType: "CLUB",
      contactUserId: owner.userId,
      contactName: "Đại diện",
      contactEmail: "clb@udn.vn",
    },
  });
  competitionId = (
    await db.prisma.competition.create({
      data: {
        organizerUnitId: unit.id,
        slug: "khoi-nghiep-xanh",
        title: "Khởi nghiệp Xanh",
        template: "HACKATHON_48H",
        registrationDeadline: new Date("2027-01-01T12:00:00Z"),
        minTeamSize: 2,
        maxTeamSize: 4,
        createdById: owner.userId,
      },
    })
  ).id;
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

interface PersonOptions extends SessionOverrides {
  readonly consentVersion?: string | null;
  readonly consentWithdrawn?: boolean;
  readonly anonRestrictedUntil?: Date;
}

async function createPerson(options: PersonOptions = {}) {
  const person = await createSession(db.prisma, options);
  const version = options.consentVersion === undefined ? CONSENT_POLICY_VERSION : null;
  const consentVersion = options.consentVersion ?? version;
  await db.prisma.user.update({
    where: { id: person.userId },
    data: {
      universityId,
      ...(options.anonRestrictedUntil === undefined
        ? {}
        : { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: options.anonRestrictedUntil }),
    },
  });
  if (consentVersion !== null) {
    await db.prisma.consentRecord.create({
      data: {
        userId: person.userId,
        purpose: "CHAT_HISTORY",
        policyVersion: consentVersion,
        grantedAt: new Date(),
        withdrawnAt: options.consentWithdrawn === true ? new Date() : null,
      },
    });
  }
  return person;
}

type Person = Awaited<ReturnType<typeof createPerson>>;

interface RoomOptions {
  readonly openedAt?: Date;
  readonly status?: string;
  readonly leftIndex?: number;
}

/** Phòng 1-1 như Worker tạo: mỗi người có bản đăng ký đã xác nhận và một bí danh. */
async function createRoom(people: readonly Person[], options: RoomOptions = {}) {
  sessionCounter += 1;
  const openedAt = options.openedAt ?? new Date();
  const discussionEndsAt = new Date(openedAt.getTime() + DISCUSSION_MS);
  const session = await db.prisma.dropSession.create({
    data: {
      competitionId,
      startsAt: new Date(Date.UTC(2026, 11, 1) + sessionCounter * 1000),
      status: "DISCUSSING",
      promptSnapshot: "Giảm rác thải nhựa trong ký túc xá.",
    },
  });
  const room = await db.prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      status: options.status ?? "DISCUSSING",
      discussionEndsAt,
      choiceEndsAt: new Date(discussionEndsAt.getTime() + CHOICE_MS),
    },
  });
  const participantIds: string[] = [];
  for (const [index, person] of people.entries()) {
    const registration = await db.prisma.dropRegistration.create({
      data: {
        sessionId: session.id,
        userId: person.userId,
        kind: "INDIVIDUAL",
        universityId,
        statement: `Nhận định của người thứ ${index + 1}`,
        primaryAxis: "TECH_DATA",
        filterStatus: "ACCEPTED",
        confirmedAt: openedAt,
      },
    });
    const participant = await db.prisma.dropParticipant.create({
      data: {
        sessionId: session.id,
        roomId: room.id,
        userId: person.userId,
        registrationId: registration.id,
        side: "SOLO",
        alias: index === 0 ? "Cú Công nghệ" : "Sáo Kinh doanh",
        isDecider: true,
        leftAt: options.leftIndex === index ? new Date() : null,
      },
    });
    participantIds.push(participant.id);
  }
  return { roomId: room.id, participantIds, discussionEndsAt };
}

async function connectDrop(node: RunningNode, person: Person): Promise<ClientSocket> {
  const socket = connect(node, { token: person.token, namespace: DROP_NAMESPACE });
  expect(await connectOutcome(socket)).toBe("connected");
  return socket;
}

function emit<T = Record<string, unknown>>(
  socket: ClientSocket,
  event: string,
  body: unknown,
): Promise<T & Partial<SocketErrorBody>> {
  return socket.timeout(EVENT_TIMEOUT_MS).emitWithAck(event, body) as Promise<
    T & Partial<SocketErrorBody>
  >;
}

const join = (socket: ClientSocket, roomId: string) =>
  emit<DropRoomDetail>(socket, DROP_EVENTS.joinRoom, { roomId });

const send = (
  socket: ClientSocket,
  roomId: string,
  text: string,
  clientMsgId: string = randomUUID(),
) => emit<{ messageId: string }>(socket, DROP_EVENTS.sendMessage, { roomId, clientMsgId, text });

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

function collect<T>(socket: ClientSocket, event: string): T[] {
  const received: T[] = [];
  socket.on(event, (payload: T) => received.push(payload));
  return received;
}

const silence = () => new Promise((resolve) => setTimeout(resolve, SILENCE_MS));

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
