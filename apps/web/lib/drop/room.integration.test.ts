// Test tích hợp API-50 trên PostgreSQL và Redis thật (N03, QT1, QT5, QT11, T-070): quyền xem phòng,
// khôi phục khi tải lại, giai đoạn theo giờ máy chủ và không lộ danh tính.
import { dropPresenceKey, readRedisUrl, type DropRoomDetail } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import Redis from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, createSession } from "@/lib/auth/session";

import { getDropRoomEndpoint } from "./room-endpoints";
import { createGetDropRoomHandler } from "./room-handlers";
import { readOnlineParticipants } from "./room-presence";

const NOW = new Date("2026-12-20T13:05:00.000Z");
const OPENED_AT = new Date("2026-12-20T13:02:00.000Z");
const DISCUSSION_ENDS_AT = new Date("2026-12-20T13:10:00.000Z");
const CHOICE_ENDS_AT = new Date("2026-12-20T13:11:30.000Z");
const MISSING_ROOM_ID = "0193a000-0000-7000-8000-000000000000";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t070_web");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
}, 120_000);

beforeEach(async () => {
  await db.reset();
});

afterAll(async () => {
  await redis?.quit();
  await db?.drop();
});

interface GetOptions {
  readonly now?: Date;
  readonly redisClient?: () => Redis;
}

async function getRoom(roomId: string, cookie: string | undefined, options: GetOptions = {}) {
  const route = apiRoute(
    getDropRoomEndpoint,
    createGetDropRoomHandler({
      prisma: () => db.prisma,
      onlineParticipants: (ids) =>
        readOnlineParticipants(options.redisClient ?? (() => redis), ids),
      now: () => options.now ?? NOW,
    }),
  );
  const response = await route(
    new Request(`http://localhost:3000/api/v1/drop-rooms/${roomId}`, {
      headers: cookie === undefined ? {} : { cookie },
    }),
    { params: Promise.resolve({ roomId }) },
  );
  const body = (await response.json()) as DropRoomDetail & { errorCode?: string; hint?: string };
  return { status: response.status, headers: response.headers, body };
}

async function createPerson(accountStatus = "ACTIVE") {
  const university = await factories.university();
  const user = await factories.user({ universityId: university.id, accountStatus });
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t070",
    now: NOW,
  });
  return { user, university, cookie: `${SESSION_COOKIE}=${session.token}` };
}

type Person = Awaited<ReturnType<typeof createPerson>>;

async function createCompetition(ownerId: string, universityId: string) {
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId,
      name: "CLB Khởi nghiệp",
      unitType: "CLUB",
      contactUserId: ownerId,
      contactName: "Đại diện",
      contactEmail: "clb@udn.vn",
    },
  });
  return db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: "khoi-nghiep-xanh",
      title: "Khởi nghiệp Xanh",
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01T12:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById: ownerId,
    },
  });
}

/** Phòng Đội–ứng viên: Trưởng nhóm, một thành viên không tự đăng ký và một ứng viên. */
async function createTeamRoom() {
  const [leader, mate, candidate] = [
    await createPerson(),
    await createPerson(),
    await createPerson(),
  ];
  const competition = await createCompetition(leader.user.id, leader.university.id);
  const team = await db.prisma.team.create({
    data: { competitionId: competition.id, name: "Đội bí mật của VKU", source: "DIRECT" },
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
      kind: "TEAM_CANDIDATE",
      teamId: team.id,
      discussionEndsAt: DISCUSSION_ENDS_AT,
      choiceEndsAt: CHOICE_ENDS_AT,
    },
  });

  const join = async (
    person: Person,
    side: "TEAM" | "CANDIDATE",
    alias: string,
    statement: string | null,
    isDecider: boolean,
  ) => {
    const registration =
      statement === null
        ? null
        : await db.prisma.dropRegistration.create({
            data: {
              sessionId: session.id,
              userId: person.user.id,
              kind: side === "TEAM" ? "TEAM" : "INDIVIDUAL",
              teamId: side === "TEAM" ? team.id : null,
              universityId: person.university.id,
              statement,
              primaryAxis: "TECH_DATA",
              filterStatus: "ACCEPTED",
              confirmedAt: OPENED_AT,
            },
          });
    const participant = await db.prisma.dropParticipant.create({
      data: {
        sessionId: session.id,
        roomId: room.id,
        userId: person.user.id,
        registrationId: registration?.id ?? null,
        side,
        alias,
        isDecider,
      },
    });
    return participant.id;
  };

  return {
    leader,
    mate,
    candidate,
    roomId: room.id,
    ids: {
      leader: await join(leader, "TEAM", "Cú Công nghệ", "Đội cần người làm dữ liệu.", true),
      mate: await join(mate, "TEAM", "Sóc Đồng đội", null, false),
      candidate: await join(candidate, "CANDIDATE", "Sáo Kinh doanh", "Mình làm dữ liệu.", true),
    },
  };
}

const addMessage = (roomId: string, body: string, overrides: Record<string, unknown> = {}) =>
  db.prisma.dropMessage.create({
    data: {
      roomId,
      kind: "SYSTEM_NOTICE",
      body,
      createdAt: OPENED_AT,
      purgeAfter: CHOICE_ENDS_AT,
      ...overrides,
    },
  });

describe("API-50 quyền xem phòng", () => {
  it("chưa đăng nhập: 401; người ngoài và phòng không tồn tại: 404", async () => {
    const { roomId } = await createTeamRoom();
    const outsider = await createPerson();

    expect((await getRoom(roomId, undefined)).status).toBe(401);
    for (const id of [roomId, MISSING_ROOM_ID]) {
      const reply = await getRoom(id, outsider.cookie);
      expect(reply.status).toBe(404);
      expect(reply.body).toMatchObject({ errorCode: "NOT_FOUND" });
      expect(reply.body.hint).toBeTruthy();
    }
  });

  it("roomId không phải UUID: 400 VALIDATION_ERROR", async () => {
    const { leader } = await createTeamRoom();
    const reply = await getRoom("phong-1", leader.cookie);
    expect(reply.status).toBe(400);
    expect(reply.body.errorCode).toBe("VALIDATION_ERROR");
  });

  it("người đã rời phòng: 404", async () => {
    const { mate, roomId, ids } = await createTeamRoom();
    await db.prisma.dropParticipant.update({ where: { id: ids.mate }, data: { leftAt: NOW } });
    expect((await getRoom(roomId, mate.cookie)).status).toBe(404);
  });

  it("phiên bị thu hồi giữa chừng: 401; tài khoản bị khóa: 403", async () => {
    const { leader, mate, roomId } = await createTeamRoom();
    expect((await getRoom(roomId, leader.cookie)).status).toBe(200);

    await db.prisma.authSession.updateMany({
      where: { userId: leader.user.id },
      data: { revokedAt: NOW, revokedReason: "LOGOUT" },
    });
    await db.prisma.user.update({
      where: { id: mate.user.id },
      data: { accountStatus: "SUSPENDED" },
    });

    expect((await getRoom(roomId, leader.cookie)).status).toBe(401);
    expect((await getRoom(roomId, mate.cookie)).body.errorCode).toBe("ACCOUNT_SUSPENDED");
  });
});

describe("API-50 nội dung trả về", () => {
  it("khôi phục đủ trạng thái: giờ máy chủ, bí danh, giới thiệu, tin và ý đã ghim", async () => {
    const { candidate, roomId, ids } = await createTeamRoom();
    const pinned = await addMessage(roomId, "ý đã ghim", { isPinned: true });
    await addMessage(roomId, "tin bị ẩn", { isHidden: true, isPinned: true });
    await redis.set(dropPresenceKey(ids.leader), "1", "EX", 30);

    const reply = await getRoom(roomId, candidate.cookie);

    expect(reply.status).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("no-store");
    expect(reply.body).toMatchObject({
      roomId,
      kind: "TEAM_CANDIDATE",
      status: "DISCUSSING",
      phaseEndsAt: DISCUSSION_ENDS_AT.toISOString(),
      serverTime: NOW.toISOString(),
      me: { alias: "Sáo Kinh doanh", side: "CANDIDATE", isDecider: true },
      teamIntro: "Đội cần người làm dữ liệu.",
      candidateStatement: null,
      pinnedMessageIds: [pinned.id],
    });
    expect(reply.body.participants).toEqual([
      { alias: "Cú Công nghệ", side: "TEAM", online: true },
      { alias: "Sáo Kinh doanh", side: "CANDIDATE", online: false },
      { alias: "Sóc Đồng đội", side: "TEAM", online: false },
    ]);
    expect(reply.body.messages.map((message) => [message.alias, message.text])).toEqual([
      ["Hệ thống", "ý đã ghim"],
    ]);
  });

  it("không lộ họ tên, email, trường, mã người dùng hay tên đội ở bất kỳ góc nhìn nào (QT5)", async () => {
    const { leader, mate, candidate, roomId } = await createTeamRoom();
    const people = [leader, mate, candidate];
    for (const viewer of people) {
      const text = JSON.stringify((await getRoom(roomId, viewer.cookie)).body);
      for (const { user, university } of people) {
        for (const secret of [user.id, user.email, user.fullName, university.id, university.name]) {
          expect(text).not.toContain(secret);
        }
      }
      expect(text).not.toContain("Đội bí mật của VKU");
    }
  });

  it.each([
    ["đúng mốc hết thảo luận", DISCUSSION_ENDS_AT, "CHOOSING", CHOICE_ENDS_AT],
    ["đúng mốc hết lựa chọn", CHOICE_ENDS_AT, "CLOSED", CHOICE_ENDS_AT],
  ])("%s: trạng thái %#", async (_name, now, status, phaseEndsAt) => {
    const { leader, roomId } = await createTeamRoom();
    const reply = await getRoom(roomId, leader.cookie, { now });
    expect(reply.body).toMatchObject({ status, phaseEndsAt: phaseEndsAt.toISOString() });
  });

  it("Redis mất kết nối vẫn khôi phục được phòng, coi như không ai trực tuyến", async () => {
    const { leader, roomId } = await createTeamRoom();
    const reply = await getRoom(roomId, leader.cookie, {
      redisClient: () => {
        throw new Error("Redis hỏng");
      },
    });
    expect(reply.status).toBe(200);
    expect(reply.body.participants.every((participant) => !participant.online)).toBe(true);
  });
});
