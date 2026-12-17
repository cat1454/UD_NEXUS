// Giữ chỗ, kết thúc sớm, câu hỏi gợi mở và ghim ý trên hai tiến trình Realtime, PostgreSQL và Redis thật
// (T-071: N03, QT5, QT6; TC-13, TC-14, TC-15 của 06-phien-ghep-doi-test-cases.md).
import { randomUUID } from "node:crypto";

import {
  DROP_EVENTS,
  DROP_SYSTEM_LABEL,
  dropJoinedKey,
  type DropMessagePayload,
} from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import type { Socket as ClientSocket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  collect,
  connectDrop,
  createDropFixtures,
  emit,
  join,
  send,
  silence,
  type DropFixtures,
  type RoomOptions,
} from "../testing/drop-room";
import {
  disconnectAll,
  nextEvent,
  startNode,
  stopNode,
  waitForAdapterSubscribers,
  type RunningNode,
} from "../testing/harness";

import { createPrismaLifecycleStore } from "./lifecycle-store";

const FAST_MS = 50;
const SECOND = 1_000;
const WAIT = { timeout: 5_000, interval: 25 };
const QUESTIONS = ["Ai đang gặp vấn đề này?", "Đo kết quả bằng cách nào?"];

let db: TestDatabase;
let nodeA: RunningNode;
let nodeB: RunningNode;
let fixtures: DropFixtures;
/** Cả hai tiến trình dùng chung đồng hồ này; test tua nhanh thay vì chờ thật. */
let skewMs = 0;
const now = () => new Date(Date.now() + skewMs);
const advance = (seconds: number) => {
  skewMs += seconds * SECOND;
};

beforeAll(async () => {
  db = await createTestDatabase("it_t071_rt");
  fixtures = await createDropFixtures(db.prisma);
  const options = { now, dropSweepIntervalMs: FAST_MS, timeSyncIntervalMs: FAST_MS };
  nodeA = await startNode(db.prisma, options);
  nodeB = await startNode(db.prisma, options);
  await waitForAdapterSubscribers(nodeA.redis[0]!, 2, "socket.io-request#/drop#");
}, 120_000);

beforeEach(() => {
  skewMs = 0;
});

afterEach(async () => {
  disconnectAll();
  // Phòng của test trước không được lọt vào lượt quét của test sau.
  await db.prisma.dropRoom.updateMany({ data: { status: "CLOSED" } });
});

afterAll(async () => {
  await stopNode(nodeA);
  await stopNode(nodeB);
  await db?.drop();
});

/** Người thứ nhất ở tiến trình A, những người sau ở tiến trình B, tất cả đã vào phòng. */
async function openRoom(size = 2, options: RoomOptions = {}) {
  const people = [];
  for (let index = 0; index < size; index += 1) people.push(await fixtures.createPerson());
  const room = await fixtures.createRoom(people, options);
  const sockets: ClientSocket[] = [];
  for (const [index, person] of people.entries()) {
    const socket = await connectDrop(index === 0 ? nodeA : nodeB, person);
    expect(await join(socket, room.roomId)).toMatchObject({ roomId: room.roomId });
    sockets.push(socket);
  }
  return { ...room, people, sockets, a: sockets[0]!, b: sockets[1]! };
}

const findRoom = (id: string) => db.prisma.dropRoom.findUniqueOrThrow({ where: { id } });
const findParticipant = (id: string) =>
  db.prisma.dropParticipant.findUniqueOrThrow({ where: { id } });

async function drop(observer: ClientSocket, leaving: ClientSocket) {
  const left = nextEvent<{ alias: string; reconnectDeadline: string }>(
    observer,
    DROP_EVENTS.participantLeft,
  );
  leaving.disconnect();
  return left;
}

describe("giữ chỗ 60 giây (WS-08, TC-14)", () => {
  it("ghi lần vào đầu và không đổi khi join lại", async () => {
    const { a, roomId, participantIds } = await openRoom();
    const id = participantIds[0]!;
    const p = await findParticipant(id);
    const matchedAt = new Date(Date.now() - 15000);
    await db.prisma.dropSession.update({
      where: { id: p.sessionId },
      data: { matchedAt, status: "DISCUSSING" },
    });
    await db.prisma.dropParticipant.update({ where: { id }, data: { joinedAt: matchedAt } });
    await join(a, roomId);
    const first = await findParticipant(id);
    expect(first.joinedAt.getTime()).toBeGreaterThan(matchedAt.getTime());
    await join(a, roomId);
    expect((await findParticipant(id)).joinedAt).toEqual(first.joinedAt);
  });

  it.each([60_000, 60_001])("vào lại sau %i ms trước lượt quét kế tiếp", async (elapsed) => {
    const { a, b, people, participantIds, roomId } = await openRoom();
    await drop(a, b);
    const id = participantIds[1]!;
    const { disconnectedAt } = await findParticipant(id);
    const at = new Date(disconnectedAt!.getTime() + elapsed);
    const node = await startNode(db.prisma, { now: () => at, dropSweepIntervalMs: 60_000 });
    try {
      await waitForAdapterSubscribers(node.redis[0]!, 3, "socket.io-request#/drop#");
      const back = await connectDrop(node, people[1]!);
      const response = await join(back, roomId);
      if (elapsed === 60_000) {
        expect(response).toMatchObject({ roomId });
        expect(await findParticipant(id)).toMatchObject({ leftAt: null, disconnectedAt: null });
      } else {
        expect(response).toMatchObject({ errorCode: "NOT_FOUND" });
        expect((await findParticipant(id)).leftAt).toEqual(at);
        expect((await findRoom(roomId)).status).toBe("ENDED_EARLY");
      }
      back.disconnect();
    } finally {
      await stopNode(node);
    }
  });

  it("mất mạng rồi vào lại sau 45 giây: báo cho phòng, giữ nguyên vị trí, phòng tiếp tục", async () => {
    const { a, b, people, participantIds, roomId } = await openRoom();

    const left = await drop(a, b);

    const { disconnectedAt } = await findParticipant(participantIds[1]!);
    expect(left).toEqual({
      alias: "Sáo Kinh doanh",
      reconnectDeadline: new Date(disconnectedAt!.getTime() + 60 * SECOND).toISOString(),
    });

    advance(45);
    const rejoined = nextEvent(a, DROP_EVENTS.participantRejoined);
    const back = await connectDrop(nodeA, people[1]!);
    expect(await join(back, roomId)).toMatchObject({
      status: "DISCUSSING",
      me: { alias: "Sáo Kinh doanh" },
    });
    expect(await rejoined).toEqual({ alias: "Sáo Kinh doanh", reconnectDeadline: null });

    // Qua mốc 60 giây của lần mất kết nối đầu: không được tính vào người đã vào lại.
    advance(30);
    await silence();
    expect(await findParticipant(participantIds[1]!)).toMatchObject({
      disconnectedAt: null,
      leftAt: null,
    });
    expect((await findRoom(roomId)).status).toBe("DISCUSSING");
    expect(await send(back, roomId, "mình vào lại rồi")).toHaveProperty("messageId");
  });

  it("còn tab khác trong phòng thì không coi là mất kết nối", async () => {
    const { a, b, people, participantIds, roomId } = await openRoom();
    await join(await connectDrop(nodeA, people[1]!), roomId);
    const left = collect(a, DROP_EVENTS.participantLeft);

    b.disconnect();
    await silence();

    expect(left).toEqual([]);
    expect((await findParticipant(participantIds[1]!)).disconnectedAt).toBeNull();
  });

  it("tiến trình giữ socket chết: người từng vào phòng được giữ chỗ, người chưa vào thì không", async () => {
    const people = [await fixtures.createPerson(), await fixtures.createPerson()];
    const { roomId, participantIds } = await fixtures.createRoom(people);
    const a = await connectDrop(nodeA, people[0]!);
    await join(a, roomId);
    const left = collect<{ alias: string }>(a, DROP_EVENTS.participantLeft);
    await silence();
    expect(left).toEqual([]);

    // Đã vào phòng nhưng cờ trực tuyến hết hạn mà không có sự kiện disconnect.
    await nodeA.redis[0]!.set(dropJoinedKey(participantIds[1]!), "1", "EX", 60);

    await vi.waitFor(() => expect(left).toMatchObject([{ alias: "Sáo Kinh doanh" }]), WAIT);
  });

  it("người đang nối mà bị ghi nhầm mất kết nối thì được gỡ, không bị đẩy ra", async () => {
    const { participantIds, roomId } = await openRoom();
    await db.prisma.dropParticipant.update({
      where: { id: participantIds[1]! },
      data: { disconnectedAt: new Date(Date.now() - 120 * SECOND) },
    });

    await vi.waitFor(
      async () => expect((await findParticipant(participantIds[1]!)).disconnectedAt).toBeNull(),
      WAIT,
    );
    expect((await findRoom(roomId)).status).toBe("DISCUSSING");
  });
});

describe("kết thúc sớm (WS-12, TC-15)", () => {
  it("phòng 1-1: một bên rời quá 60 giây thì đóng phòng, báo đúng một lần, không lộ danh tính", async () => {
    const { a, b, people, participantIds, roomId } = await openRoom();
    const ended = collect(a, DROP_EVENTS.roomEndedEarly);
    const state = nextEvent<{ status: string }>(
      a,
      DROP_EVENTS.roomState,
      (payload) => payload.status === "ENDED_EARLY",
    );
    const left = await drop(a, b);

    advance(61);
    const finalState = await state;
    await silence();

    expect(ended).toEqual([{ reason: "PEER_LEFT" }]);
    const room = await findRoom(roomId);
    expect(room).toMatchObject({ status: "ENDED_EARLY", outcome: null });
    expect(room.closedAt).toEqual((await findParticipant(participantIds[1]!)).leftAt);
    const peer = await db.prisma.user.findUniqueOrThrow({ where: { id: people[1]!.userId } });
    const sent = JSON.stringify([ended, left, finalState]);
    for (const secret of [peer.id, peer.email, peer.fullName]) expect(sent).not.toContain(secret);

    expect(await send(a, roomId, "còn ai không")).toMatchObject({ errorCode: "CONFLICT" });
    const back = await connectDrop(nodeA, people[1]!);
    expect(await join(back, roomId)).toMatchObject({ errorCode: "NOT_FOUND" });
  });

  it("phòng Đội–ứng viên: thành viên thường rời thì phòng vẫn tiếp tục", async () => {
    const { a, sockets, participantIds, roomId } = await openRoom(3, { kind: "TEAM_CANDIDATE" });
    const ended = collect(a, DROP_EVENTS.roomEndedEarly);
    expect(await drop(a, sockets[2]!)).toMatchObject({ alias: "Én Thiết kế" });

    advance(61);
    await vi.waitFor(
      async () => expect((await findParticipant(participantIds[2]!)).leftAt).not.toBeNull(),
      WAIT,
    );
    await silence();

    expect(ended).toEqual([]);
    expect((await findRoom(roomId)).status).toBe("DISCUSSING");
    expect(await send(a, roomId, "đội vẫn còn đây")).toHaveProperty("messageId");
  });

  it.each([
    ["Trưởng nhóm", 0],
    ["ứng viên", 1],
  ])("phòng Đội–ứng viên: %s rời quá 60 giây thì đóng phòng", async (_name, index) => {
    const { sockets, roomId } = await openRoom(3, { kind: "TEAM_CANDIDATE" });
    const member = sockets[2]!;
    const ended = nextEvent(member, DROP_EVENTS.roomEndedEarly);
    await drop(member, sockets[index]!);

    advance(61);

    expect(await ended).toEqual({ reason: "PEER_LEFT" });
    expect((await findRoom(roomId)).status).toBe("ENDED_EARLY");
  });

  it("quét trễ qua lúc chuyển pha vẫn đóng phòng nếu đã hết hạn giữ chỗ trước đó", async () => {
    const { a, b, participantIds, roomId } = await openRoom();
    advance(6 * 60 + 59);
    await drop(a, b);
    advance(62);
    await vi.waitFor(async () => {
      expect((await findRoom(roomId)).status).toBe("ENDED_EARLY");
      expect((await findParticipant(participantIds[1]!)).leftAt).not.toBeNull();
    });
  });

  it("hết giờ thảo luận thì hạn giữ chỗ không đóng phòng: còn 1,5 phút để chọn", async () => {
    const { a, b, participantIds, roomId } = await openRoom();
    advance(7.5 * 60);
    await drop(a, b);

    advance(61);
    await silence();

    expect((await findRoom(roomId)).status).toBe("DISCUSSING");
    expect((await findParticipant(participantIds[1]!)).leftAt).toBeNull();
    expect(await join(a, roomId)).toMatchObject({ status: "CHOOSING" });
  });
});

describe("câu hỏi gợi mở khi im lặng (WS-05, WS-06, TC-13)", () => {
  it("quá 90 giây thì cả phòng nhận một câu 'Hệ thống'; im lặng tiếp thì tới câu sau, hết thì dừng", async () => {
    const { a, b, roomId } = await openRoom(2, { questions: QUESTIONS });
    const prompts = [a, b].map((socket) => collect(socket, DROP_EVENTS.systemPrompt));
    const messages = [a, b].map((socket) =>
      collect<DropMessagePayload>(socket, DROP_EVENTS.messageCreated),
    );

    advance(85);
    await silence();
    expect(prompts).toEqual([[], []]);

    const first = { questionId: 1, text: QUESTIONS[0] };
    const second = { questionId: 2, text: QUESTIONS[1] };
    advance(6);
    await vi.waitFor(() => expect(prompts).toEqual([[first], [first]]), WAIT);
    await silence();
    expect(prompts).toEqual([[first], [first]]);

    advance(91);
    await vi.waitFor(() => expect(prompts[1]).toEqual([first, second]), WAIT);
    advance(91);
    await silence();

    expect(prompts).toEqual(Array(2).fill([first, second]));
    for (const received of messages) {
      expect(received).toMatchObject(
        QUESTIONS.map((text) => ({ kind: "SYSTEM_PROMPT", alias: DROP_SYSTEM_LABEL, text })),
      );
    }
    const rows = await db.prisma.dropMessage.findMany({ where: { roomId } });
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({ kind: "SYSTEM_PROMPT", participantId: null });
      expect(row.purgeAfter.getTime() - row.createdAt.getTime()).toBe(90 * 86_400 * SECOND);
    }
    expect((await findRoom(roomId)).promptCursor).toBe(2);
    expect((await join(a, roomId)).messages).toHaveLength(2);
  });

  it("tin của người dùng tính lại 90 giây", async () => {
    const { a, b, roomId } = await openRoom(2, { questions: QUESTIONS });
    const prompts = collect(b, DROP_EVENTS.systemPrompt);
    advance(60);
    expect(await send(a, roomId, "mình nghĩ nên khảo sát trước")).toHaveProperty("messageId");

    advance(60);
    await silence();
    expect(prompts).toEqual([]);

    advance(31);
    await vi.waitFor(() => expect(prompts).toHaveLength(1), WAIT);
  });

  it.each([
    ["BTC chưa soạn câu hỏi", [], 91],
    ["phòng đã hết 8 phút thảo luận", QUESTIONS, 8 * 60 + 1],
  ])("không hỏi khi %s", async (_name, questions, seconds) => {
    const { roomId } = await openRoom(2, { questions });
    advance(seconds);
    await silence();
    expect(await db.prisma.dropMessage.count({ where: { roomId } })).toBe(0);
  });
});

describe("ghi có điều kiện khi nhiều tiến trình cùng quét", () => {
  const at = new Date();
  const ago = (seconds: number) => new Date(at.getTime() - seconds * SECOND);

  it("hết hạn giữ chỗ: đúng 60 giây chưa tính là rời, quá hạn chỉ một lượt đóng được phòng", async () => {
    const people = [await fixtures.createPerson(), await fixtures.createPerson()];
    const { participantIds } = await fixtures.createRoom(people);
    const id = participantIds[0]!;
    const store = createPrismaLifecycleStore(db.prisma);
    // Tắt quét nền với phòng này bằng cách gọi store với mốc riêng, trước hạn thật của hai tiến trình.
    skewMs = -600 * SECOND;
    await db.prisma.dropParticipant.update({ where: { id }, data: { disconnectedAt: ago(60) } });

    expect(await store.expireReconnect(id, ago(60), at)).toBeNull();
    const results = await Promise.all([
      store.expireReconnect(id, ago(60), new Date(at.getTime() + 1)),
      store.expireReconnect(id, ago(60), new Date(at.getTime() + 1)),
    ]);

    expect(results.filter((result) => result !== null)).toEqual([{ hasEndedRoom: true }]);
  });

  it("câu gợi mở: chỉ một lượt lưu được, và không lưu khi có người vừa nhắn", async () => {
    const people = [await fixtures.createPerson(), await fixtures.createPerson()];
    const { roomId, participantIds } = await fixtures.createRoom(people);
    await db.prisma.dropRoom.update({ where: { id: roomId }, data: { createdAt: ago(200) } });
    const store = createPrismaLifecycleStore(db.prisma);
    const prompt = (cursor: number, since: Date) =>
      store.createPrompt({
        messageId: randomUUID(),
        roomId,
        cursor,
        text: "Câu hỏi",
        at,
        since,
        purgeAfter: new Date(at.getTime() + SECOND),
      });

    const results = await Promise.all([prompt(0, ago(90)), prompt(0, ago(90))]);
    expect([...results].sort()).toEqual([false, true]);

    await db.prisma.dropMessage.create({
      data: {
        roomId,
        participantId: participantIds[0]!,
        kind: "USER",
        body: "vừa nhắn",
        createdAt: new Date(at.getTime() + 95 * SECOND),
        purgeAfter: new Date(at.getTime() + 200 * SECOND),
      },
    });
    expect(await prompt(1, new Date(at.getTime() + SECOND))).toBe(false);
    expect((await findRoom(roomId)).promptCursor).toBe(1);
  });
});

describe("ghim ý (WS-07)", () => {
  const pin = (socket: ClientSocket, roomId: string, messageId: string, pinned = true) =>
    emit(socket, DROP_EVENTS.pinMessage, { roomId, messageId, pinned });

  it("ghim và bỏ ghim phát cho cả phòng, lặp lại không phát thêm, tải lại vẫn còn", async () => {
    const { a, b, roomId } = await openRoom();
    const { messageId } = await send(a, roomId, "ý quan trọng");
    const pinned = collect(a, DROP_EVENTS.messagePinned);

    expect(await pin(b, roomId, messageId)).toEqual({ messageId, pinned: true });
    expect(await pin(b, roomId, messageId)).toEqual({ messageId, pinned: true });
    await silence();
    expect(pinned).toEqual([{ messageId, pinned: true }]);
    expect((await join(a, roomId)).pinnedMessageIds).toEqual([messageId]);

    expect(await pin(a, roomId, messageId, false)).toEqual({ messageId, pinned: false });
    await vi.waitFor(() => expect(pinned).toHaveLength(2), WAIT);
    expect((await join(a, roomId)).pinnedMessageIds).toEqual([]);
  });

  it("từ chối người ngoài phòng, tin của phòng khác, tin đang ẩn và thân sai", async () => {
    const { a, roomId } = await openRoom();
    const other = await openRoom();
    const { messageId } = await send(a, roomId, "ý của phòng này");

    expect(await pin(other.a, roomId, messageId)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await pin(other.a, other.roomId, messageId)).toMatchObject({ errorCode: "NOT_FOUND" });
    expect(await pin(a, roomId, "tin-1")).toMatchObject({ errorCode: "VALIDATION_ERROR" });
    await db.prisma.dropMessage.update({ where: { id: messageId }, data: { isHidden: true } });
    expect(await pin(a, roomId, messageId)).toMatchObject({ errorCode: "NOT_FOUND" });
    const row = await db.prisma.dropMessage.findUniqueOrThrow({ where: { id: messageId } });
    expect(row.isPinned).toBe(false);
  });

  it("ghim được trong lúc chọn, không ghim được khi phòng đã kết thúc", async () => {
    const { a, roomId } = await openRoom();
    const { messageId } = await send(a, roomId, "ý cuối giờ");
    advance(8 * 60 + 1);
    expect(await pin(a, roomId, messageId)).toEqual({ messageId, pinned: true });
    advance(90);
    expect(await pin(a, roomId, messageId, false)).toMatchObject({ errorCode: "CONFLICT" });
  });
});
