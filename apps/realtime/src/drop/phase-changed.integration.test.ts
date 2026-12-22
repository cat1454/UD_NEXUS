// WS-09 phase_changed trên hai tiến trình Realtime với đồng hồ giả lập (N04, #380): báo đúng một lần
// cho từng thành viên đang nối khi hết 8 phút thảo luận, kể cả khi vào lại quanh mốc chuyển.
import { DROP_EVENTS, type DropRoomDetail } from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  collect,
  connectDrop,
  createDropFixtures,
  emit,
  join,
  silence,
  type DropFixtures,
  type RoomOptions,
} from "../testing/drop-room";
import {
  EVENT_TIMEOUT_MS,
  disconnectAll,
  startNode,
  stopNode,
  waitForAdapterSubscribers,
  type RunningNode,
} from "../testing/harness";

const DROP_ADAPTER_CHANNEL = "socket.io-request#/drop#";
const CHOICE_MS = 90_000;
/** Ngắn hơn khoảng chờ `silence()`, để mỗi lần chờ có nhiều lượt quét và đồng bộ. */
const FAST_INTERVAL_MS = 40;

interface PhaseChanged {
  readonly phase: string;
  readonly phaseEndsAt: string;
}

let db: TestDatabase;
let nodeA: RunningNode;
let nodeB: RunningNode;
let fixtures: DropFixtures;
let clock = new Date();

beforeAll(async () => {
  db = await createTestDatabase("it_380_rt");
  fixtures = await createDropFixtures(db.prisma);
  const options = {
    now: () => clock,
    dropSweepIntervalMs: FAST_INTERVAL_MS,
    timeSyncIntervalMs: FAST_INTERVAL_MS,
  };
  nodeA = await startNode(db.prisma, options);
  nodeB = await startNode(db.prisma, options);
  await waitForAdapterSubscribers(nodeA.redis[0]!, 2, DROP_ADAPTER_CHANNEL);
}, 120_000);

beforeEach(() => {
  clock = new Date();
});

afterEach(disconnectAll);

afterAll(async () => {
  await stopNode(nodeA);
  await stopNode(nodeB);
  await db?.drop();
});

/** Hai người đã vào phòng, A ở tiến trình A và B ở tiến trình B. */
async function openRoom(options: RoomOptions = {}) {
  const alice = await fixtures.createPerson();
  const bob = await fixtures.createPerson();
  const room = await fixtures.createRoom([alice, bob], { openedAt: clock, ...options });
  const a = await connectDrop(nodeA, alice);
  const b = await connectDrop(nodeB, bob);
  const events = {
    a: collect<PhaseChanged>(a, DROP_EVENTS.phaseChanged),
    b: collect(b, DROP_EVENTS.phaseChanged),
  };
  await join(a, room.roomId);
  await join(b, room.roomId);
  const choosing = {
    phase: "CHOOSING",
    phaseEndsAt: new Date(room.discussionEndsAt.getTime() + CHOICE_MS).toISOString(),
  };
  return { alice, bob, a, b, events, choosing, ...room };
}

const waitForCount = (events: readonly unknown[], count: number) =>
  expect.poll(() => events.length, { timeout: EVENT_TIMEOUT_MS }).toBe(count);

const at = (date: Date, offsetMs: number) => new Date(date.getTime() + offsetMs);

describe("phase_changed (WS-09, N04)", () => {
  it.each(["ONE_ON_ONE", "TEAM_CANDIDATE"] as const)(
    "phòng %s: không phát sớm, đúng mốc thì mỗi người nhận một lần, khớp trạng thái phòng",
    async (kind) => {
      const { a, roomId, events, choosing, discussionEndsAt } = await openRoom({ kind });

      clock = at(discussionEndsAt, -1);
      await silence();
      expect(events).toEqual({ a: [], b: [] });

      clock = discussionEndsAt;
      await waitForCount(events.a, 1);
      await waitForCount(events.b, 1);
      // Worker ghi CHOOSING sau đó và nhiều lượt quét, đồng bộ nữa cũng không phát lại.
      await db.prisma.dropRoom.update({ where: { id: roomId }, data: { status: "CHOOSING" } });
      await emit(a, DROP_EVENTS.syncTime, { roomId });
      await silence();
      expect(events).toEqual({ a: [choosing], b: [choosing] });

      const detail = await emit<DropRoomDetail>(a, DROP_EVENTS.joinRoom, { roomId });
      expect(detail).toMatchObject({ status: choosing.phase, phaseEndsAt: choosing.phaseEndsAt });
      await silence();
      expect(events.a).toHaveLength(1);
    },
  );

  it("không gửi sang phòng khác còn đang thảo luận", async () => {
    const first = await openRoom();
    const later = await openRoom({ openedAt: at(clock, 60_000) });

    clock = first.discussionEndsAt;
    await waitForCount(first.events.a, 1);
    await silence();

    expect(later.events).toEqual({ a: [], b: [] });
  });

  it("vào lại ở tiến trình khác ngay trước mốc thì nhận một lần, kết nối cũ không nhận", async () => {
    const { alice, a, roomId, events, choosing, discussionEndsAt } = await openRoom();
    clock = at(discussionEndsAt, -1);
    a.disconnect();
    const back = await connectDrop(nodeB, alice);
    const received = collect<PhaseChanged>(back, DROP_EVENTS.phaseChanged);
    expect((await join(back, roomId)).status).toBe("DISCUSSING");

    clock = discussionEndsAt;
    await waitForCount(received, 1);
    await silence();

    expect(received).toEqual([choosing]);
    expect(events).toEqual({ a: [], b: [choosing] });
  });

  it("vào lại sau mốc thì biết pha qua ack, không nhận phase_changed", async () => {
    const { alice, a, roomId, events, choosing, discussionEndsAt } = await openRoom();
    clock = at(discussionEndsAt, -1);
    a.disconnect();
    clock = discussionEndsAt;
    await waitForCount(events.b, 1);
    const back = await connectDrop(nodeA, alice);
    const received = collect<PhaseChanged>(back, DROP_EVENTS.phaseChanged);

    const detail = await join(back, roomId);
    await silence();

    expect(detail).toMatchObject({ status: "CHOOSING", phaseEndsAt: choosing.phaseEndsAt });
    expect(received).toEqual([]);
  });

  it("phòng đã kết thúc sớm thì không báo chuyển pha", async () => {
    const { roomId, events, discussionEndsAt } = await openRoom();
    await db.prisma.dropRoom.update({
      where: { id: roomId },
      data: { status: "ENDED_EARLY", closedAt: clock },
    });

    clock = discussionEndsAt;
    await silence();

    expect(events).toEqual({ a: [], b: [] });
  });
});
