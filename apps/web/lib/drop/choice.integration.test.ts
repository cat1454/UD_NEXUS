// Test tích hợp API-51 và API-52 trên PostgreSQL thật (N04, QT3, QT5, T-098): TC-16 → TC-19 qua REST.
import { type DropRoomOutcomePayload } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { getDropRoomOutcomeEndpoint, submitDropChoiceEndpoint } from "./choice-endpoints";
import {
  createGetDropRoomOutcomeHandler,
  createSubmitDropChoiceHandler,
  type DropChoiceDeps,
} from "./choice-handlers";

const DISCUSSION_ENDS_AT = new Date("2026-12-20T13:08:00.000Z");
const CHOICE_ENDS_AT = new Date("2026-12-20T13:09:30.000Z");
const IN_WINDOW = new Date("2026-12-20T13:08:30.000Z");
const ORIGIN = "http://localhost:3000";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let clock = IN_WINDOW;
let published: string[] = [];

const deps = (): DropChoiceDeps => ({
  prisma: () => db.prisma,
  now: () => clock,
  publishOutcome: (roomId) => {
    published.push(roomId);
    return Promise.resolve();
  },
});

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t098_web");
  factories = createTestFactories(db.prisma);
}, 120_000);

beforeEach(async () => {
  await db.reset();
  clock = IN_WINDOW;
  published = [];
});

afterAll(async () => {
  await db?.drop();
});

async function createPerson(universityId?: string) {
  const university = universityId ? { id: universityId } : await factories.university();
  const user = await factories.user({ universityId: university.id });
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t098",
    now: IN_WINDOW,
  });
  return {
    user,
    universityId: university.id,
    cookie: `${SESSION_COOKIE}=${session.token}`,
    csrf: deriveCsrfToken(session.token),
  };
}
type Person = Awaited<ReturnType<typeof createPerson>>;

async function createOneOnOne() {
  const a = await createPerson();
  const b = await createPerson();
  const outsider = await createPerson();
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: a.universityId,
      name: "CLB",
      unitType: "CLUB",
      contactUserId: a.user.id,
      contactName: "Đại diện",
      contactEmail: "clb@udn.vn",
    },
  });
  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: "khoi-nghiep-xanh",
      title: "Khởi nghiệp Xanh",
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01T12:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById: a.user.id,
    },
  });
  const session = await db.prisma.dropSession.create({
    data: {
      competitionId: competition.id,
      startsAt: new Date("2026-12-20T13:00:00Z"),
      status: "DISCUSSING",
      promptSnapshot: "Giảm rác thải nhựa.",
    },
  });
  const room = await db.prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: DISCUSSION_ENDS_AT,
      choiceEndsAt: CHOICE_ENDS_AT,
    },
  });
  let n = 0;
  for (const person of [a, b]) {
    n += 1;
    await db.prisma.dropParticipant.create({
      data: {
        sessionId: session.id,
        roomId: room.id,
        userId: person.user.id,
        side: "SOLO",
        alias: `Bí danh ${n}`,
        isDecider: true,
      },
    });
  }
  return { a, b, outsider, room, competition, session };
}

async function put(roomId: string, person: Person | null, body: unknown) {
  const route = apiRoute(submitDropChoiceEndpoint, createSubmitDropChoiceHandler(deps()));
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN };
  if (person) {
    headers.cookie = person.cookie;
    headers[CSRF_HEADER] = person.csrf;
  }
  const response = await route(
    new Request(`${ORIGIN}/api/v1/drop-rooms/${roomId}/choice`, {
      method: "PUT",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ roomId }) },
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function getOutcome(roomId: string, person: Person) {
  const route = apiRoute(getDropRoomOutcomeEndpoint, createGetDropRoomOutcomeHandler(deps()));
  const response = await route(
    new Request(`${ORIGIN}/api/v1/drop-rooms/${roomId}/outcome`, {
      headers: { cookie: person.cookie },
    }),
    { params: Promise.resolve({ roomId }) },
  );
  return {
    status: response.status,
    body: (await response.json()) as DropRoomOutcomePayload & { errorCode?: string },
  };
}

describe("API-51 PUT /drop-rooms/{roomId}/choice", () => {
  it("ghi lựa chọn, đổi được trong cửa sổ, chỉ trả lại lựa chọn của chính mình", async () => {
    const { a, b, room } = await createOneOnOne();
    await put(room.id, b, { choice: "REVEAL" });
    const first = await put(room.id, a, { choice: "REVEAL" });
    expect(first).toEqual({ status: 200, body: { accepted: true, choice: "REVEAL" } });
    const changed = await put(room.id, a, { choice: "SAVE_CONNECTION" });
    expect(changed.body).toEqual({ accepted: true, choice: "SAVE_CONNECTION" });
    expect(await db.prisma.dropRevealChoice.count({ where: { roomId: room.id } })).toBe(2);
  });

  it("từ chối: chưa đăng nhập, người ngoài phòng, ngoài cửa sổ, lựa chọn sai", async () => {
    const { a, outsider, room } = await createOneOnOne();
    expect((await put(room.id, null, { choice: "END" })).status).toBe(401);
    expect((await put(room.id, outsider, { choice: "END" })).status).toBe(404);
    expect((await put(room.id, a, { choice: "MAYBE" })).body.errorCode).toBe("VALIDATION_ERROR");
    clock = new Date(DISCUSSION_ENDS_AT.getTime() - 1);
    expect((await put(room.id, a, { choice: "END" })).body.errorCode).toBe("CHOICE_WINDOW_CLOSED");
    clock = CHOICE_ENDS_AT;
    const late = await put(room.id, a, { choice: "REVEAL" });
    expect(late).toMatchObject({ status: 409, body: { errorCode: "CHOICE_WINDOW_CLOSED" } });
  });

  it("thành viên đội không phải Trưởng nhóm nhận 403 FORBIDDEN", async () => {
    const { a, room, session } = await createOneOnOne();
    const mate = await createPerson();
    await db.prisma.dropParticipant.create({
      data: {
        sessionId: session.id,
        roomId: room.id,
        userId: mate.user.id,
        side: "TEAM",
        alias: "Bí danh phụ",
        isDecider: false,
      },
    });
    void a;
    expect(await put(room.id, mate, { choice: "REVEAL" })).toMatchObject({
      status: 403,
      body: { errorCode: "FORBIDDEN" },
    });
  });
});

describe("API-52 GET /drop-rooms/{roomId}/outcome", () => {
  it("409 CONFLICT khi phòng chưa hết giờ chọn, kể cả sau khi đã chọn", async () => {
    const { a, room } = await createOneOnOne();
    await put(room.id, a, { choice: "REVEAL" });
    const result = await getOutcome(room.id, a);
    expect(result).toMatchObject({ status: 409, body: { errorCode: "CONFLICT" } });
  });

  it("hết giờ: chốt thay Worker một lần, báo Realtime một lần, REVEAL + REVEAL lộ họ tên và trường", async () => {
    const { a, b, room } = await createOneOnOne();
    await put(room.id, a, { choice: "REVEAL" });
    await put(room.id, b, { choice: "REVEAL" });
    clock = CHOICE_ENDS_AT;

    const [forA, forB] = await Promise.all([getOutcome(room.id, a), getOutcome(room.id, b)]);

    expect(forA.status).toBe(200);
    expect(forA.body.outcome).toBe("TEAM_FORMED");
    expect(forA.body.revealedMembers).toEqual([
      {
        userId: b.user.id,
        fullName: b.user.fullName,
        universityName: expect.any(String) as string,
      },
    ]);
    expect(forB.body.revealedMembers?.map((m) => m.userId)).toEqual([a.user.id]);
    expect(Object.keys(forA.body.revealedMembers?.[0] ?? {}).sort()).toEqual([
      "fullName",
      "universityName",
      "userId",
    ]);
    expect(JSON.stringify(forA.body)).not.toContain(b.user.email);
    expect(forA.body.teamId).toBe(forB.body.teamId);
    expect(published.length).toBeLessThanOrEqual(1);
    expect(await db.prisma.team.count()).toBe(1);
    expect(forA.body.takeawayCardId).not.toBeNull();
    await getOutcome(room.id, a);
    expect(published).toHaveLength(1);
  });

  it.each([
    ["REVEAL", "SAVE_CONNECTION"],
    ["SAVE_CONNECTION", "REVEAL"],
  ] as const)("không mở kênh sau đình chỉ (%s + %s)", async (first, second) => {
    const { a, b, room } = await createOneOnOne();
    expect((await put(room.id, a, { choice: first })).status).toBe(200);
    expect((await put(room.id, b, { choice: second })).status).toBe(200);
    await db.prisma.user.update({ where: { id: b.user.id }, data: { accountStatus: "SUSPENDED" } });
    clock = CHOICE_ENDS_AT;
    expect((await getOutcome(room.id, a)).body).toMatchObject({
      outcome: "ENDED",
      savedConnectionId: null,
    });
    expect(await db.prisma.savedConnection.count()).toBe(0);
  });
  it("REVEAL + SAVE_CONNECTION: CONNECTION_SAVED, không có revealedMembers, không có đội", async () => {
    const { a, b, room } = await createOneOnOne();
    await put(room.id, a, { choice: "REVEAL" });
    await put(room.id, b, { choice: "SAVE_CONNECTION" });
    clock = CHOICE_ENDS_AT;
    const result = await getOutcome(room.id, a);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ outcome: "CONNECTION_SAVED", teamId: null });
    expect("revealedMembers" in result.body).toBe(false);
    expect(result.body.savedConnectionId).not.toBeNull();
    expect(await db.prisma.team.count()).toBe(0);
  });

  it("người ngoài phòng nhận 404", async () => {
    const { outsider, room } = await createOneOnOne();
    clock = CHOICE_ENDS_AT;
    expect((await getOutcome(room.id, outsider)).status).toBe(404);
  });
});
