// Namespace /editor trên hai tiến trình Realtime, PostgreSQL và Redis thật (T-056: U07, QT7,
// WS-18 → WS-21): chỉ thành viên đội vào phòng bài nộp, khóa trường hết hạn khi ngừng heartbeat.
import { randomUUID } from "node:crypto";

import {
  EDITOR_BRIDGE_CHANNEL,
  EDITOR_EVENTS,
  EDITOR_NAMESPACE,
  createRedisSubmissionFieldLockStore,
  editorBridgeMessage,
  submissionFieldLockKey,
  type FieldLockChangedPayload,
  type RenewableFieldLockStore,
  type SocketErrorBody,
} from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { createPrismaEditorStore } from "./store";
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
} from "../testing/harness";

const EDITOR_ADAPTER_CHANNEL = "socket.io-request#/editor#";
const LOCK_TTL_MS = 1_200;
const RECONCILE_MS = 100;
const SILENCE_MS = 400;

let db: TestDatabase;
let nodeA: RunningNode;
let nodeB: RunningNode;
let lockStore: RenewableFieldLockStore;
let failingStore: RenewableFieldLockStore;
let failingNode: RunningNode;
let isRedisDown = false;
let isDbDown = false;
let storeNode: RunningNode;
let universityId: string;
let counter = 0;

beforeAll(async () => {
  db = await createTestDatabase("it_t056_rt");
  universityId = (
    await db.prisma.university.create({ data: { code: "VKU", name: "Trường ĐH Việt - Hàn" } })
  ).id;
  nodeA = await startNode(db.prisma, { editorReconcileIntervalMs: RECONCILE_MS });
  lockStore = createRedisSubmissionFieldLockStore(nodeA.redis[0]!, { ttlMs: LOCK_TTL_MS });
  const dead = () => Promise.reject(new Error("Redis down"));
  failingStore = {
    ...lockStore,
    acquireOrRenew: dead,
    renew: dead,
    release: dead,
    listActive: (id, now) => (isRedisDown ? dead() : lockStore.listActive(id, now)),
  };
  nodeB = await startNode(db.prisma, {
    editorReconcileIntervalMs: RECONCILE_MS,
    lockStore,
  });
  failingNode = await startNode(db.prisma, {
    editorReconcileIntervalMs: RECONCILE_MS,
    lockStore: failingStore,
  });
  const realStore = createPrismaEditorStore(db.prisma);
  storeNode = await startNode(db.prisma, {
    editorReconcileIntervalMs: RECONCILE_MS,
    lockStore,
    editorStore: {
      ...realStore,
      activeMemberIds: (ids) =>
        isDbDown ? Promise.reject(new Error("CSDL down")) : realStore.activeMemberIds(ids),
    },
  });
  await waitForAdapterSubscribers(nodeB.redis[0]!, 4, EDITOR_ADAPTER_CHANNEL);
}, 120_000);

afterEach(disconnectAll);

afterAll(async () => {
  await stopNode(nodeA);
  await stopNode(nodeB);
  await stopNode(failingNode);
  await stopNode(storeNode);
  await db?.drop();
});

async function createPerson() {
  const person = await createSession(db.prisma);
  await db.prisma.user.update({ where: { id: person.userId }, data: { universityId } });
  return person;
}

/** Đội có hai thành viên và một bài nộp; kèm một người ngoài đội. */
async function createSubmissionFixture() {
  counter += 1;
  const [leader, member, outsider] = [
    await createPerson(),
    await createPerson(),
    await createPerson(),
  ];
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId,
      name: `CLB ${counter}`,
      unitType: "CLUB",
      contactUserId: leader.userId,
      contactName: "Đại diện",
      contactEmail: `clb${counter}@udn.vn`,
    },
  });
  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `t056-${counter}`,
      title: `Cuộc thi ${counter}`,
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01T12:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById: leader.userId,
    },
  });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      status: "OPEN",
      opensAt: new Date("2027-01-01T00:00:00Z"),
      submissionDeadline: new Date("2027-02-01T00:00:00Z"),
    },
  });
  const team = await db.prisma.team.create({
    data: {
      competitionId: competition.id,
      name: `Đội ${counter}`,
      status: "RECRUITING",
      source: "DIRECT",
    },
  });
  await db.prisma.teamMember.createMany({
    data: [
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: leader.userId,
        universityId,
        role: "LEADER",
      },
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: member.userId,
        universityId,
        role: "MEMBER",
      },
    ],
  });
  const submission = await db.prisma.submission.create({
    data: { teamId: team.id, roundId: round.id },
  });
  return { leader, member, outsider, submissionId: submission.id };
}

type Person = Awaited<ReturnType<typeof createPerson>>;

function connectEditor(node: RunningNode, person: Person) {
  return connect(node, { token: person.token, namespace: EDITOR_NAMESPACE });
}

function emit<T extends object>(
  socket: ReturnType<typeof connectEditor>,
  event: string,
  body: object,
): Promise<T> {
  return socket.timeout(EVENT_TIMEOUT_MS).emitWithAck(event, body) as Promise<T>;
}

async function joinAs(node: RunningNode, person: Person, submissionId: string) {
  const socket = connectEditor(node, person);
  expect(await connectOutcome(socket)).toBe("connected");
  const reply = await emit<{ locks: unknown[] } & Partial<SocketErrorBody>>(
    socket,
    EDITOR_EVENTS.joinSubmission,
    { submissionId },
  );
  return { socket, reply };
}

function acquire(submissionId: string, fieldKey: string, person: Person) {
  return lockStore.acquireOrRenew({
    submissionId,
    fieldKey,
    userId: person.userId,
    userName: `Tên ${person.userId.slice(0, 4)}`,
    now: new Date(),
  });
}

/** Chờ khoảng im lặng để khẳng định socket không nhận sự kiện nào khớp. */
async function expectNoEvent(socket: ReturnType<typeof connectEditor>, event: string) {
  let received = false;
  const listener = () => {
    received = true;
  };
  socket.on(event, listener);
  await new Promise((resolve) => setTimeout(resolve, SILENCE_MS));
  socket.off(event, listener);
  expect(received).toBe(false);
}

describe("WS-18 join_submission: chỉ thành viên đội", () => {
  it("thành viên vào được và nhận khóa đang có; người ngoài nhận NOT_FOUND", async () => {
    const { leader, member, outsider, submissionId } = await createSubmissionFixture();
    await acquire(submissionId, "summary", leader);

    const joined = await joinAs(nodeB, member, submissionId);
    const denied = await joinAs(nodeB, outsider, submissionId);

    expect(joined.reply.locks).toEqual([
      {
        fieldKey: "summary",
        lockedBy: expect.stringContaining("Tên") as string,
        expiresAt: expect.stringContaining("T") as string,
      },
    ]);
    expect(denied.reply.errorCode).toBe("NOT_FOUND");
  });

  it("từ chối kết nối không có phiên và submissionId sai định dạng", async () => {
    const { leader } = await createSubmissionFixture();
    const anonymous = connect(nodeA, { namespace: EDITOR_NAMESPACE });
    expect(await connectOutcome(anonymous)).not.toBe("connected");

    const { reply } = await joinAs(nodeA, leader, "không-phải-uuid");
    expect(reply.errorCode).toBe("VALIDATION_ERROR");
  });
});

describe("WS-20, WS-21: tin từ Web tới đúng phòng của đội, qua hai tiến trình", () => {
  it("hai socket thật nhận field_lock_changed và draft_updated; người ngoài đội không nhận", async () => {
    const fixtureA = await createSubmissionFixture();
    const fixtureB = await createSubmissionFixture();
    const leader = await joinAs(nodeA, fixtureA.leader, fixtureA.submissionId);
    const member = await joinAs(nodeB, fixtureA.member, fixtureA.submissionId);
    // Người của đội khác đang ở phòng của bài nộp khác trên cùng namespace.
    const otherTeam = await joinAs(nodeB, fixtureB.leader, fixtureB.submissionId);
    const outsider = await joinAs(nodeA, fixtureA.outsider, fixtureA.submissionId);
    const lockEvent = (s: typeof leader) =>
      nextEvent<FieldLockChangedPayload>(s.socket, EDITOR_EVENTS.fieldLockChanged);
    const gotLeader = lockEvent(leader);
    const gotMember = lockEvent(member);

    await nodeA.redis[0]!.publish(
      EDITOR_BRIDGE_CHANNEL,
      editorBridgeMessage({
        type: "field_lock_changed",
        submissionId: fixtureA.submissionId,
        fieldKey: "summary",
        lockedBy: "Trưởng nhóm",
        lockedByUserId: fixtureA.leader.userId,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }),
    );
    const draftSeen = nextEvent<{ fieldKey: string; version: number; updatedBy: string }>(
      member.socket,
      EDITOR_EVENTS.draftUpdated,
    );
    await nodeA.redis[0]!.publish(
      EDITOR_BRIDGE_CHANNEL,
      editorBridgeMessage({
        type: "draft_updated",
        submissionId: fixtureA.submissionId,
        fieldKeys: ["problem"],
        version: 3,
        updatedBy: "Trưởng nhóm",
      }),
    );

    expect((await gotLeader).lockedBy).toBe("Trưởng nhóm");
    expect((await gotMember).fieldKey).toBe("summary");
    expect(await draftSeen).toMatchObject({
      fieldKey: "problem",
      version: 3,
      updatedBy: "Trưởng nhóm",
    });
    await expectNoEvent(otherTeam.socket, EDITOR_EVENTS.fieldLockChanged);
    await expectNoEvent(outsider.socket, EDITOR_EVENTS.fieldLockChanged);
    await expectNoEvent(outsider.socket, EDITOR_EVENTS.draftUpdated);
  });

  it("bỏ qua tin Pub/Sub sai định dạng mà không làm hỏng phòng", async () => {
    const f = await createSubmissionFixture();
    const member = await joinAs(nodeB, f.member, f.submissionId);
    await nodeA.redis[0]!.publish(EDITOR_BRIDGE_CHANNEL, "{không phải json");
    const next = nextEvent(member.socket, EDITOR_EVENTS.draftUpdated);
    await nodeA.redis[0]!.publish(
      EDITOR_BRIDGE_CHANNEL,
      editorBridgeMessage({
        type: "draft_updated",
        submissionId: f.submissionId,
        fieldKeys: ["a"],
        version: 1,
        updatedBy: "X",
      }),
    );
    expect(await next).toMatchObject({ fieldKey: "a" });
  });
});

describe("WS-19 lock_heartbeat và khóa hết hạn (TTL rút ngắn trong test)", () => {
  it("gia hạn WS-19 khi client không gửi callback", async () => {
    const f = await createSubmissionFixture();
    const holder = await joinAs(nodeB, f.leader, f.submissionId);
    await acquire(f.submissionId, "summary", f.leader);
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, LOCK_TTL_MS / 4));
      holder.socket.emit(EDITOR_EVENTS.lockHeartbeat, {
        submissionId: f.submissionId,
        fieldKey: "summary",
      });
    }
    expect(await lockStore.listActive(f.submissionId, new Date())).toHaveLength(1);
  });

  it("heartbeat gia hạn khóa; ngừng heartbeat thì khóa hết hạn và phòng nhận lockedBy null", async () => {
    const f = await createSubmissionFixture();
    const holder = await joinAs(nodeB, f.leader, f.submissionId);
    const watcher = await joinAs(nodeB, f.member, f.submissionId);
    await acquire(f.submissionId, "summary", f.leader);
    const expired = nextEvent<FieldLockChangedPayload>(
      watcher.socket,
      EDITOR_EVENTS.fieldLockChanged,
      (p) => p.lockedBy === null,
    );

    // Gia hạn quá 2 lần TTL: nếu heartbeat không có tác dụng thì khóa đã hết hạn từ lâu.
    for (let i = 0; i < 4; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, LOCK_TTL_MS / 4));
      const reply = await emit<{ expiresAt?: string }>(holder.socket, EDITOR_EVENTS.lockHeartbeat, {
        submissionId: f.submissionId,
        fieldKey: "summary",
      });
      expect(reply.expiresAt).toBeDefined();
    }
    expect(await lockStore.listActive(f.submissionId, new Date())).toHaveLength(1);

    // Ngừng heartbeat.
    const event = await expired;
    expect(event).toMatchObject({ fieldKey: "summary", lockedBy: null, expiresAt: null });
    expect(await lockStore.listActive(f.submissionId, new Date())).toHaveLength(0);
    const late = await emit<Partial<SocketErrorBody>>(holder.socket, EDITOR_EVENTS.lockHeartbeat, {
      submissionId: f.submissionId,
      fieldKey: "summary",
    });
    expect(late.errorCode).toBe("NOT_FOUND");
  });

  it("WS-19 chỉ gia hạn tab còn giữ khóa sau khi tab kia nhả", async () => {
    const f = await createSubmissionFixture();
    const first = await joinAs(nodeB, f.leader, f.submissionId);
    const second = await joinAs(nodeB, f.leader, f.submissionId);
    const field = { submissionId: f.submissionId, fieldKey: "summary" };
    const owner = { ...field, userId: f.leader.userId, userName: "Leader", now: new Date() };
    const a = randomUUID();
    const b = randomUUID();
    await lockStore.acquireOrRenew({ ...owner, editorId: a });
    await lockStore.acquireOrRenew({ ...owner, editorId: b });
    expect(await lockStore.release({ ...owner, editorId: a })).toBe("RETAINED");
    expect(
      await emit(first.socket, EDITOR_EVENTS.lockHeartbeat, { ...field, editorId: a }),
    ).toMatchObject({ errorCode: "NOT_FOUND" });
    const renewed = await emit<{ expiresAt?: string }>(second.socket, EDITOR_EVENTS.lockHeartbeat, {
      ...field,
      editorId: b,
    });
    expect(renewed.expiresAt).toBeTypeOf("string");
    expect((await acquire(f.submissionId, "summary", f.member)).acquired).toBe(false);
    expect(await lockStore.release({ ...owner, editorId: b })).toBe("RELEASED");
  });

  it("người khác không gia hạn được khóa (FIELD_LOCKED); người ngoài đội bị từ chối", async () => {
    const f = await createSubmissionFixture();
    const other = await joinAs(nodeB, f.member, f.submissionId);
    const serverSocket = nodeB.server.io.of(EDITOR_NAMESPACE).sockets.get(other.socket.id ?? "");
    if (!serverSocket) throw new Error("Thiếu socket của thành viên");
    Object.assign(serverSocket.data, { correlationId: "trace-editor-056" });
    const outsider = await joinAs(nodeB, f.outsider, f.submissionId);
    await acquire(f.submissionId, "summary", f.leader);

    const byOther = await emit<Partial<SocketErrorBody>>(
      other.socket,
      EDITOR_EVENTS.lockHeartbeat,
      {
        submissionId: f.submissionId,
        fieldKey: "summary",
      },
    );
    const socket = connectEditor(nodeB, f.outsider);
    await connectOutcome(socket);
    const byOutsider = await emit<Partial<SocketErrorBody>>(socket, EDITOR_EVENTS.lockHeartbeat, {
      submissionId: f.submissionId,
      fieldKey: "summary",
    });

    expect(byOther.errorCode).toBe("FIELD_LOCKED");
    expect(byOther.correlationId).toBe("trace-editor-056");
    expect(byOutsider.errorCode).toBe("NOT_FOUND");
    expect(outsider.reply.errorCode).toBe("NOT_FOUND");
    expect(await lockStore.listActive(f.submissionId, new Date())).toHaveLength(1);
  });

  it("nối lại: join_submission mới trả khóa hiện tại, khóa khác trường được giữ song song", async () => {
    const f = await createSubmissionFixture();
    const first = await joinAs(nodeB, f.member, f.submissionId);
    await acquire(f.submissionId, "summary", f.leader);
    await acquire(f.submissionId, "problem", f.member);
    first.socket.disconnect();

    const again = await joinAs(nodeB, f.member, f.submissionId);

    expect(again.reply.locks.map((l) => (l as { fieldKey: string }).fieldKey).sort()).toEqual([
      "problem",
      "summary",
    ]);
  });
});

describe("Redis lỗi", () => {
  afterEach(() => {
    isRedisDown = false;
  });

  it("join và heartbeat trả SERVICE_NOT_READY, không treo", async () => {
    isRedisDown = true;
    const f = await createSubmissionFixture();
    const socket = connectEditor(failingNode, f.leader);
    await connectOutcome(socket);

    const join = await emit<Partial<SocketErrorBody>>(socket, EDITOR_EVENTS.joinSubmission, {
      submissionId: f.submissionId,
    });
    const beat = await emit<Partial<SocketErrorBody>>(socket, EDITOR_EVENTS.lockHeartbeat, {
      submissionId: f.submissionId,
      fieldKey: "summary",
    });

    expect(join.errorCode).toBe("SERVICE_NOT_READY");
    expect(beat.errorCode).toBe("SERVICE_NOT_READY");
  });

  it("đối chiếu lỗi thì giữ nguyên trạng thái, không phát khóa hết hạn giả", async () => {
    const f = await createSubmissionFixture();
    const { socket } = await joinAs(failingNode, f.member, f.submissionId);
    const seen = nextEvent<FieldLockChangedPayload>(
      socket,
      EDITOR_EVENTS.fieldLockChanged,
      (p) => p.lockedBy !== null,
    );
    await acquire(f.submissionId, "summary", f.leader);
    await seen;

    isRedisDown = true;
    // Khóa thật đã hết hạn trong Redis, nhưng không đọc được Redis thì không được phát "hết hạn".
    await new Promise((resolve) => setTimeout(resolve, LOCK_TTL_MS));
    await expectNoEvent(socket, EDITOR_EVENTS.fieldLockChanged);
  });
});

describe("kho khóa trên Redis thật (Lua nguyên tử)", () => {
  it("hai yêu cầu đồng thời chỉ một người giữ; người khác nhả hoặc gia hạn không làm mất khóa", async () => {
    const f = await createSubmissionFixture();

    const results = await Promise.all([
      acquire(f.submissionId, "summary", f.leader),
      acquire(f.submissionId, "summary", f.member),
    ]);
    const winner = results.find((r) => r.acquired)!;
    const loser = results.find((r) => !r.acquired)!;
    const loserId = loser.lock.lockedByUserId === f.leader.userId ? f.member : f.leader;

    const released = await lockStore.release({
      submissionId: f.submissionId,
      fieldKey: "summary",
      userId: loserId.userId,
    });
    const renewed = await lockStore.renew({
      submissionId: f.submissionId,
      fieldKey: "summary",
      userId: loserId.userId,
      now: new Date(),
    });
    const other = await acquire(f.submissionId, "problem", loserId);

    expect(results.filter((r) => r.acquired)).toHaveLength(1);
    expect(winner.lock.lockedByUserId).not.toBe(loserId.userId);
    expect(released).toBe("NOT_OWNER");
    expect(renewed.status).toBe("NOT_OWNER");
    expect(other.acquired).toBe(true);
    const active = await lockStore.listActive(f.submissionId, new Date());
    expect(active.map((l) => l.fieldKey)).toEqual(["problem", "summary"]);
  });
});

describe("người rời hoặc bị xóa khỏi đội", () => {
  afterEach(() => {
    isDbDown = false;
  });

  const publishDraft = (f: { submissionId: string }, version: number) =>
    nodeA.redis[0]!.publish(
      EDITOR_BRIDGE_CHANNEL,
      editorBridgeMessage({
        type: "draft_updated",
        submissionId: f.submissionId,
        fieldKeys: ["summary"],
        version,
        updatedBy: "Trưởng nhóm",
      }),
    );
  const removeMember = (f: { member: Person; submissionId: string }) =>
    db.prisma.teamMember.updateMany({
      where: { userId: f.member.userId, leftAt: null },
      data: { leftAt: new Date() },
    });

  it("vừa rời đội không còn nhận WS-20/21, thành viên còn lại vẫn nhận; heartbeat bị từ chối", async () => {
    const f = await createSubmissionFixture();
    const removed = await joinAs(nodeB, f.member, f.submissionId);
    const kept = await joinAs(nodeB, f.leader, f.submissionId);
    const firstLock = nextEvent<FieldLockChangedPayload>(
      removed.socket,
      EDITOR_EVENTS.fieldLockChanged,
    );
    await acquire(f.submissionId, "summary", f.member);
    expect((await firstLock).fieldKey).toBe("summary");
    const key = submissionFieldLockKey(f.submissionId, "summary");
    const before = await nodeA.redis[0]!.hget(key, "expiresAtMs");
    expect(before).not.toBeNull();

    await removeMember(f);
    const keptSeen = nextEvent<{ version: number }>(kept.socket, EDITOR_EVENTS.draftUpdated);
    const secondLock = nextEvent<FieldLockChangedPayload>(
      kept.socket,
      EDITOR_EVENTS.fieldLockChanged,
    );
    const silence = Promise.all([
      expectNoEvent(removed.socket, EDITOR_EVENTS.draftUpdated),
      expectNoEvent(removed.socket, EDITOR_EVENTS.fieldLockChanged),
    ]);
    await publishDraft(f, 7);
    await acquire(f.submissionId, "problem", f.leader);
    await Promise.all([
      silence,
      expect(keptSeen).resolves.toMatchObject({ version: 7 }),
      expect(secondLock).resolves.toMatchObject({ fieldKey: "problem" }),
    ]);
    const beat = await emit<Partial<SocketErrorBody>>(removed.socket, EDITOR_EVENTS.lockHeartbeat, {
      submissionId: f.submissionId,
      fieldKey: "summary",
    });
    expect(beat.errorCode).toBe("NOT_FOUND");
    // Khóa không được gia hạn thêm cho người đã rời đội.
    const after = await nodeA.redis[0]!.hget(key, "expiresAtMs");
    expect([before, null]).toContain(after);
  });

  it("CSDL lỗi thì tạm ngừng phát, hết lỗi chỉ thành viên còn lại nhận được", async () => {
    const f = await createSubmissionFixture();
    const removed = await joinAs(storeNode, f.member, f.submissionId);
    const kept = await joinAs(storeNode, f.leader, f.submissionId);
    isDbDown = true;
    await removeMember(f);

    const silence = Promise.all([
      expectNoEvent(removed.socket, EDITOR_EVENTS.draftUpdated),
      expectNoEvent(kept.socket, EDITOR_EVENTS.draftUpdated),
    ]);
    await publishDraft(f, 1);
    await silence;

    isDbDown = false;
    const absent = expectNoEvent(removed.socket, EDITOR_EVENTS.draftUpdated);
    const present = nextEvent<{ version: number }>(kept.socket, EDITOR_EVENTS.draftUpdated);
    await publishDraft(f, 2);
    await Promise.all([absent, expect(present).resolves.toMatchObject({ version: 2 })]);
  });
});
