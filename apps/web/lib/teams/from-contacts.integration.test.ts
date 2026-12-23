// Test tích hợp API-68 và liên kết lịch sử ở API-22 trên PostgreSQL thật (N07, QT1, QT3, QT5, T-123).
import { closeFeedConnectionsForBlock } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { connectionRoutes } from "@/lib/feed/connections-handlers";

import { createTeamFromContactEndpoint, getTeamSpaceEndpoint } from "./endpoints";
import { createTeamFromContactHandler } from "./from-contacts";
import { createGetTeamSpaceHandler, type TeamsDeps } from "./handlers";
import { generateTeamInviteCredentials } from "./invite-crypto";

const NOW = new Date("2026-12-23T03:00:00.000Z");
const HOUR = 3_600_000;
const ORIGIN = "http://localhost:3000";
const UNKNOWN_ID = "0194f000-0000-7000-8000-0000000000ff";

let db: IsolatedTestDatabase;
let factories: TestFactories;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t123");
  factories = createTestFactories(db.prisma);
}, 120_000);
beforeEach(() => db.reset());
afterAll(() => db?.drop());

const deps: TeamsDeps = {
  prisma: () => db.prisma,
  generateInvite: generateTeamInviteCredentials,
  webOrigin: () => ORIGIN,
  inviteTtlDays: () => 7,
  now: () => NOW,
};

type StudentOverrides = Parameters<TestFactories["user"]>[0];

async function student(overrides: StudentOverrides = {}) {
  const university = await factories.university();
  return factories.user({
    universityId: university.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
    ...overrides,
  });
}
type Student = Awaited<ReturnType<typeof student>>;
const REJECTED_IDENTITY: StudentOverrides = {
  verificationStatus: "UNVERIFIED",
  verifiedAt: null,
  studentCode: "102220994",
  adminRejectedVersion: 1,
};

async function competition(
  overrides: Partial<Record<"minTeamSize" | "maxTeamSize" | "minUniversities", number>> & {
    status?: string;
    registrationDeadline?: Date;
  } = {},
) {
  const row = await factories.competition({
    status: "PUBLISHED",
    registrationDeadline: new Date(NOW.getTime() + 48 * HOUR),
    minTeamSize: 2,
    maxTeamSize: 4,
    minUniversities: 2,
    ...overrides,
  });
  await db.prisma.round.create({
    data: {
      competitionId: row.id,
      seq: 1,
      name: "Vòng 1",
      status: "OPEN",
      opensAt: new Date(NOW.getTime() - HOUR),
      submissionDeadline: new Date(NOW.getTime() + 72 * HOUR),
    },
  });
  return row;
}

async function connection(
  poster: Student,
  commenter: Student,
  overrides: { status?: string; revealByCommenter?: boolean } = {},
) {
  const post = await db.prisma.feedPost.create({ data: { authorId: poster.id, body: "Ý tưởng" } });
  const comment = await db.prisma.feedComment.create({
    data: { postId: post.id, authorId: commenter.id, directionTag: "JOIN_TEAM", body: "Cho mình" },
  });
  const row = await db.prisma.feedConnection.create({
    data: {
      postId: post.id,
      commentId: comment.id,
      posterId: poster.id,
      commenterId: commenter.id,
      requesterId: commenter.id,
      status: "REVEALED",
      requestExpiresAt: NOW,
      openedAt: new Date(NOW.getTime() - 100 * HOUR),
      // Kênh đã hết 72 giờ: liên hệ REVEALED vẫn lập đội được.
      expiresAt: new Date(NOW.getTime() - 28 * HOUR),
      revealDeadline: new Date(NOW.getTime() - 4 * HOUR),
      revealByPoster: true,
      revealByCommenter: true,
      revealedAt: new Date(NOW.getTime() - 50 * HOUR),
      ...overrides,
    },
  });
  await db.prisma.feedConnectionMessage.create({
    data: {
      connectionId: row.id,
      senderId: poster.id,
      body: "Mình cần bạn làm dữ liệu",
      purgeAfter: new Date(NOW.getTime() + 80 * 24 * HOUR),
    },
  });
  return row;
}

async function headersOf(user: { id: string; systemRole: string }) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t123",
    now: NOW,
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
}

const post = apiRoute(createTeamFromContactEndpoint, createTeamFromContactHandler(deps));
const getTeam = apiRoute(getTeamSpaceEndpoint, createGetTeamSpaceHandler(deps));

interface Reply {
  readonly status: number;
  readonly body: {
    teamId: string;
    status: string;
    inviteCode: string;
    error?: { code?: string };
    errorCode?: string;
  };
}

async function create(
  user: Student,
  input: { competitionId: string; connectionId: string; name?: string },
): Promise<Reply> {
  const response = await post(
    new Request(`${ORIGIN}/api/v1/teams/from-contacts`, {
      method: "POST",
      headers: await headersOf(user),
      body: JSON.stringify({ name: "Đội Bảng tin", ...input }),
    }),
  );
  return { status: response.status, body: (await response.json()) as Reply["body"] };
}

async function expectRejected(reply: Promise<Reply>, status: number, code: string) {
  const { status: actual, body } = await reply;
  expect({ status: actual, body: JSON.stringify(body) }).toEqual({
    status,
    body: expect.stringContaining(`"${code}"`) as string,
  });
  expect(await db.prisma.team.count({ where: { source: "FEED" } })).toBe(0);
  expect(await db.prisma.outboxEvent.count()).toBe(0);
}

async function sourceConnectionId(user: Student, teamId: string) {
  const response = await getTeam(
    new Request(`${ORIGIN}/api/v1/teams/${teamId}`, { headers: await headersOf(user) }),
    { params: Promise.resolve({ teamId }) },
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { sourceConnectionId: string | null }).sourceConnectionId;
}

async function joinTeam(teamId: string, competitionId: string, user: Student, role = "MEMBER") {
  await db.prisma.teamMember.create({
    data: { teamId, competitionId, userId: user.id, universityId: user.universityId!, role },
  });
}

describe("API-68 POST /api/v1/teams/from-contacts", () => {
  it("lập đội 2 người nguồn FEED, gắn kênh nguồn, tính QT3 và báo cho liên hệ", async () => {
    const [poster, commenter, comp] = [await student(), await student(), await competition()];
    const conn = await connection(poster, commenter);

    const { status, body } = await create(commenter, {
      competitionId: comp.id,
      connectionId: conn.id,
    });

    expect(status).toBe(201);
    expect(body.status).toBe("ELIGIBLE");
    expect(body.inviteCode).toMatch(/^[0-9A-Z]{3}-[0-9A-Z]{3}$/);
    const team = await db.prisma.team.findUniqueOrThrow({
      where: { id: body.teamId },
      include: { members: { orderBy: { role: "asc" } } },
    });
    expect(team).toMatchObject({
      source: "FEED",
      status: "ELIGIBLE",
      createdFromFeedConnectionId: conn.id,
    });
    expect(team.members.map((m) => [m.userId, m.role, m.universityId])).toEqual([
      [commenter.id, "LEADER", commenter.universityId],
      [poster.id, "MEMBER", poster.universityId],
    ]);
    const events = await db.prisma.outboxEvent.findMany();
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({
      type: "TEAM_CREATED_FROM_CONTACT",
      recipientIds: [poster.id],
      linkPath: `/teams/${team.id}`,
    });
  });

  it("hai người cùng trường không đủ liên trường thì đội ở RECRUITING", async () => {
    const poster = await student();
    const commenter = await student({ universityId: poster.universityId });
    const comp = await competition();
    const conn = await connection(poster, commenter);

    const { status, body } = await create(poster, {
      competitionId: comp.id,
      connectionId: conn.id,
    });

    expect([status, body.status]).toEqual([201, "RECRUITING"]);
  });

  it("một kênh lập được đội ở hai cuộc thi khác nhau", async () => {
    const [poster, commenter] = [await student(), await student()];
    const conn = await connection(poster, commenter);
    for (const comp of [await competition(), await competition()]) {
      const reply = await create(poster, { competitionId: comp.id, connectionId: conn.id });
      expect(reply.status).toBe(201);
    }
  });

  it("403 như nhau khi kênh không có, của người khác, chưa REVEALED hoặc đã rời", async () => {
    const [poster, commenter, stranger] = [await student(), await student(), await student()];
    const comp = await competition();
    const revealed = await connection(poster, commenter);
    const attempt = (user: Student, connectionId: string) =>
      expectRejected(create(user, { competitionId: comp.id, connectionId }), 403, "FORBIDDEN");

    await attempt(poster, UNKNOWN_ID);
    await attempt(stranger, revealed.id);
    for (const status of ["OPEN", "EXPIRED", "CLOSED"]) {
      const other = await student();
      const revealByCommenter = status === "CLOSED";
      await attempt(poster, (await connection(poster, other, { status, revealByCommenter })).id);
    }
  });

  it.each<[string, StudentOverrides]>([
    ["chưa có định danh trường", { universityId: null, verificationStatus: "UNVERIFIED" }],
    ["bị Quản trị viên từ chối xác minh", REJECTED_IDENTITY],
  ])("403 STUDENT_IDENTITY_REQUIRED khi người gọi %s (QT1)", async (_label, overrides) => {
    const me = await student(overrides);
    const conn = await connection(me, await student());
    const comp = await competition();
    await expectRejected(
      create(me, { competitionId: comp.id, connectionId: conn.id }),
      403,
      "STUDENT_IDENTITY_REQUIRED",
    );
  });

  it("409 CONFLICT khi liên hệ bị đình chỉ, đang bị hạn chế, đã ẩn danh hóa hoặc chưa định danh", async () => {
    const me = await student();
    const comp = await competition();
    const peers: StudentOverrides[] = [
      { accountStatus: "SUSPENDED" },
      { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: new Date(NOW.getTime() + HOUR) },
      { anonymizedAt: NOW },
      { universityId: null, verificationStatus: "UNVERIFIED" },
      { ...REJECTED_IDENTITY, studentCode: "102220995" },
    ];
    for (const overrides of peers) {
      const conn = await connection(me, await student(overrides));
      await expectRejected(
        create(me, { competitionId: comp.id, connectionId: conn.id }),
        409,
        "CONFLICT",
      );
    }
  });

  it("hạn chế ẩn danh đã hết hạn thì vẫn lập được đội", async () => {
    const [me, comp] = [await student(), await competition()];
    const peer = await student({ accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: NOW });
    const conn = await connection(me, peer);
    expect((await create(me, { competitionId: comp.id, connectionId: conn.id })).status).toBe(201);
  });

  it("409 ALREADY_IN_TEAM khi một trong hai người đã có đội ở cuộc thi", async () => {
    const [me, peer, comp] = [await student(), await student(), await competition()];
    const conn = await connection(me, peer);
    const team = await db.prisma.team.create({
      data: { competitionId: comp.id, name: "Đội cũ", source: "DIRECT" },
    });
    await joinTeam(team.id, comp.id, peer, "LEADER");
    for (const user of [me, peer]) {
      await expectRejected(
        create(user, { competitionId: comp.id, connectionId: conn.id }),
        409,
        "ALREADY_IN_TEAM",
      );
    }
  });

  it("409 TEAM_FULL, ROUND_NOT_OPEN và 404 theo cuộc thi", async () => {
    const me = await student();
    const conn = await connection(me, await student());
    const cases = [
      [{ minTeamSize: 1, maxTeamSize: 1, minUniversities: 1 }, 409, "TEAM_FULL"],
      [{ registrationDeadline: new Date(NOW.getTime() - 1) }, 409, "ROUND_NOT_OPEN"],
      [{ status: "DRAFT" }, 404, "NOT_FOUND"],
    ] as const;
    for (const [overrides, status, code] of cases) {
      const comp = await competition(overrides);
      await expectRejected(
        create(me, { competitionId: comp.id, connectionId: conn.id }),
        status,
        code,
      );
    }
    await expectRejected(
      create(me, { competitionId: UNKNOWN_ID, connectionId: conn.id }),
      404,
      "NOT_FOUND",
    );
  });

  it("409 CONFLICT khi trùng tên đội, không để lại đội hay thành viên dở dang", async () => {
    const [me, comp] = [await student(), await competition()];
    const conn = await connection(me, await student());
    await db.prisma.team.create({
      data: { competitionId: comp.id, name: "ĐỘI BẢNG TIN", source: "DIRECT" },
    });
    await expectRejected(
      create(me, { competitionId: comp.id, connectionId: conn.id }),
      409,
      "CONFLICT",
    );
    expect(await db.prisma.teamMember.count()).toBe(0);
  });

  it("hai người cùng bấm, hoặc một người ở hai kênh cùng bấm: chỉ một đội được lập", async () => {
    const [a, b, c, comp] = [
      await student(),
      await student(),
      await student(),
      await competition(),
    ];
    const ab = await connection(a, b);
    const ca = await connection(c, a);

    const replies = await Promise.all([
      create(a, { competitionId: comp.id, connectionId: ab.id, name: "Đội 1" }),
      create(b, { competitionId: comp.id, connectionId: ab.id, name: "Đội 2" }),
      create(c, { competitionId: comp.id, connectionId: ca.id, name: "Đội 3" }),
    ]);

    expect(replies.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await db.prisma.team.count()).toBe(1);
    expect(await db.prisma.teamMember.count()).toBe(2);
  });

  it("chặn bí danh chen vào lúc đang chờ khóa kênh: không lập đội", async () => {
    const [me, peer, comp] = [await student(), await student(), await competition()];
    const conn = await connection(me, peer);
    let reply: Promise<Reply> | undefined;
    await db.prisma.$transaction(async (tx) => {
      await tx.aliasBlock.create({
        data: {
          blockerId: peer.id,
          blockedUserId: me.id,
          contextType: "FEED_CONNECTION",
          contextId: conn.id,
          alias: "Mây",
        },
      });
      await closeFeedConnectionsForBlock(tx, peer.id, me.id);
      reply = create(me, { competitionId: comp.id, connectionId: conn.id });
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await expectRejected(reply!, 403, "FORBIDDEN");
  });
});

describe("Lịch sử trao đổi trong Không gian đội (API-22, API-65)", () => {
  it("chỉ hai người trong kênh nhận liên kết và đọc lại được tin; thành viên vào sau thì không", async () => {
    const [me, peer, third] = [await student(), await student(), await student()];
    const comp = await competition();
    const conn = await connection(me, peer);
    const { body } = await create(me, { competitionId: comp.id, connectionId: conn.id });
    await joinTeam(body.teamId, comp.id, third);

    expect(await sourceConnectionId(me, body.teamId)).toBe(conn.id);
    expect(await sourceConnectionId(peer, body.teamId)).toBe(conn.id);
    expect(await sourceConnectionId(third, body.teamId)).toBeNull();

    const unused = () => Promise.reject(new Error("không dùng khi đọc tin"));
    const routes = connectionRoutes(
      () => db.prisma,
      {
        publish: unused,
        idempotency: () => {
          throw new Error("không dùng khi đọc tin");
        },
        logger: { error: () => undefined },
      },
      () => NOW,
    );
    const read = async (user: Student) =>
      routes.messages(
        new Request(`${ORIGIN}/api/v1/connections/${conn.id}/messages`, {
          headers: await headersOf(user),
        }),
        { params: Promise.resolve({ connectionId: conn.id }) },
      );
    const history = await read(peer);
    expect(history.status).toBe(200);
    expect(await history.json()).toMatchObject({ data: [{ text: "Mình cần bạn làm dữ liệu" }] });
    expect((await read(third)).status).toBe(404);
  });

  it("chặn nhau sau khi lập đội thì ẩn liên kết; xóa kênh thì đội vẫn còn (SET NULL)", async () => {
    const [me, peer, comp] = [await student(), await student(), await competition()];
    const conn = await connection(me, peer);
    const { body } = await create(me, { competitionId: comp.id, connectionId: conn.id });
    const block = await db.prisma.aliasBlock.create({
      data: {
        blockerId: me.id,
        blockedUserId: peer.id,
        contextType: "FEED_CONNECTION",
        contextId: conn.id,
        alias: "Mây",
      },
    });
    expect(await sourceConnectionId(peer, body.teamId)).toBeNull();

    await db.prisma.aliasBlock.delete({ where: { id: block.id } });
    await db.prisma.feedConnection.delete({ where: { id: conn.id } });
    const team = await db.prisma.team.findUniqueOrThrow({ where: { id: body.teamId } });
    expect(team).toMatchObject({ source: "FEED", createdFromFeedConnectionId: null });
    expect(await sourceConnectionId(me, body.teamId)).toBeNull();
  });
});
