import { readRedisUrl } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import Redis from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { lockAccount } from "@/lib/auth/account-lock";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import {
  initRoundSubmissionEndpoint,
  saveSubmissionDraftEndpoint,
} from "@/lib/submissions/endpoints";
import { createRedisSubmissionFieldLockStore } from "@/lib/submissions/field-locks";
import {
  createInitRoundSubmissionHandler,
  createSaveSubmissionDraftHandler,
} from "@/lib/submissions/handlers";
import { lockSubmissionForUpdate } from "@/lib/locks/submission";

import {
  createTeamEndpoint,
  getTeamSpaceEndpoint,
  joinTeamByCodeEndpoint,
  removeTeamMemberEndpoint,
  transferTeamLeaderEndpoint,
} from "./endpoints";
import {
  createCreateTeamHandler,
  createGetTeamSpaceHandler,
  createJoinTeamByCodeHandler,
} from "./handlers";
import { countLockQueue } from "./test-lock-queue";
import { generateTeamInviteCredentials } from "./invite-crypto";
import { createRedisTeamInviteRateLimiter } from "./invite-rate-limit";
import {
  lockTeamForUpdate,
  lockUserIdentityForUpdate,
  teamAdvisoryLockKey,
  userAdvisoryLockKey,
} from "@/lib/locks/team";
import {
  createRemoveTeamMemberHandler,
  createTransferTeamLeaderHandler,
} from "./membership-handlers";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2027-01-05T10:00:00.000Z");
const DEADLINE = new Date("2027-01-05T12:00:00.000Z");

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t053");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
});

beforeEach(async () => {
  await db.reset();
});

afterAll(async () => {
  await redis?.quit();
  await db?.drop();
});

function routes(now = () => NOW) {
  const deps = { prisma: () => db.prisma, now };
  const fieldLockStore = () => createRedisSubmissionFieldLockStore(redis);
  return {
    remove: apiRoute(removeTeamMemberEndpoint, createRemoveTeamMemberHandler(deps)),
    transfer: apiRoute(transferTeamLeaderEndpoint, createTransferTeamLeaderHandler(deps)),
    teamSpace: apiRoute(getTeamSpaceEndpoint, createGetTeamSpaceHandler(deps)),
    join: apiRoute(
      joinTeamByCodeEndpoint,
      createJoinTeamByCodeHandler({
        ...deps,
        inviteRateLimiter: () => createRedisTeamInviteRateLimiter(redis),
        clientIpSource: () => ({ kind: "direct" }),
      }),
    ),
    create: apiRoute(
      createTeamEndpoint,
      createCreateTeamHandler({
        ...deps,
        generateInvite: generateTeamInviteCredentials,
        webOrigin: () => ORIGIN,
        inviteTtlDays: () => 7,
      }),
    ),
    init: apiRoute(
      initRoundSubmissionEndpoint,
      createInitRoundSubmissionHandler({
        ...deps,
        fieldLockStore,
      }),
    ),
    save: apiRoute(
      saveSubmissionDraftEndpoint,
      createSaveSubmissionDraftHandler({
        ...deps,
        fieldLockStore,
      }),
    ),
  };
}

type TestRoute = ReturnType<typeof routes>[keyof ReturnType<typeof routes>];

function call(
  route: TestRoute,
  method: string,
  path: string,
  params: Record<string, string>,
  headers?: HeadersInit,
  body?: object,
) {
  return route(
    new Request(ORIGIN + "/api/v1" + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve(params) },
  );
}

function remove(route: TestRoute, teamId: string, userId: string, headers?: HeadersInit) {
  return call(route, "DELETE", `/teams/${teamId}/members/${userId}`, { teamId, userId }, headers);
}

function transfer(route: TestRoute, teamId: string, newLeaderUserId: string, headers: HeadersInit) {
  return call(route, "POST", `/teams/${teamId}/leader-transfer`, { teamId }, headers, {
    newLeaderUserId,
  });
}

async function login(user: { id: string; systemRole: string }) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t053",
    now: NOW,
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
}

async function fixture(overrides: { competitionStatus?: string; roundStatus?: string } = {}) {
  const competition = await factories.competition({
    status: overrides.competitionStatus ?? "PUBLISHED",
    registrationDeadline: new Date(NOW.getTime() + 60_000),
    minTeamSize: 2,
    maxTeamSize: 3,
    minUniversities: 2,
  });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      status: overrides.roundStatus ?? "OPEN",
      opensAt: new Date("2027-01-01T00:00:00.000Z"),
      submissionDeadline: DEADLINE,
    },
  });
  const [uniA, uniB] = await Promise.all([factories.university(), factories.university()]);
  const student = (universityId: string) =>
    factories.user({
      systemRole: "STUDENT",
      verificationStatus: "DOMAIN_VERIFIED",
      universityId,
      verifiedAt: NOW,
    });
  const [leader, member, teammate, outsider] = await Promise.all([
    student(uniA.id),
    student(uniB.id),
    student(uniA.id),
    student(uniB.id),
  ]);
  const team = await db.prisma.team.create({
    data: {
      competitionId: competition.id,
      name: "Đội T-053",
      status: "ELIGIBLE",
      source: "DIRECT",
      inviteCode: "K7XP3M",
      inviteExpiresAt: DEADLINE,
    },
  });
  await db.prisma.teamMember.createMany({
    data: [
      { userId: leader.id, universityId: uniA.id, role: "LEADER" },
      { userId: member.id, universityId: uniB.id, role: "MEMBER" },
      { userId: teammate.id, universityId: uniA.id, role: "MEMBER" },
    ].map((item) => ({ ...item, competitionId: competition.id, teamId: team.id })),
  });

  return { competition, round, team, leader, member, teammate, outsider };
}

async function expectError(response: Response, status: number, errorCode: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ errorCode });
}

function membership(teamId: string, userId: string) {
  return db.prisma.teamMember.findFirstOrThrow({ where: { teamId, userId } });
}

async function waitForLockWaiters(key: string, count = 1) {
  await vi.waitFor(
    async () => {
      expect(await countLockQueue(db, key)).toBeGreaterThanOrEqual(count);
    },
    { timeout: 3_000, interval: 15 },
  );
}

describe("T-053: thành viên đội và chuyển Trưởng nhóm trên PostgreSQL/Redis", () => {
  it("loại thành viên, giữ lịch sử và hạ ELIGIBLE về RECRUITING khi thiếu số trường", async () => {
    const { team, leader, member } = await fixture();
    const api = routes();
    const leaderHeaders = await login(leader);
    const removed = await remove(api.remove, team.id, member.id.toUpperCase(), leaderHeaders);

    expect(removed.status).toBe(204);
    expect(await removed.text()).toBe("");
    expect(await membership(team.id, member.id)).toMatchObject({
      leftAt: NOW,
      removedById: leader.id,
    });
    const space = await call(
      api.teamSpace,
      "GET",
      `/teams/${team.id}`,
      { teamId: team.id },
      leaderHeaders,
    );
    expect(await space.json()).toMatchObject({
      status: "RECRUITING",
      eligibility: {
        memberCount: 2,
        universityCount: 1,
        reasons: ["INSUFFICIENT_UNIVERSITIES"],
      },
    });
    await expectError(
      await remove(api.remove, team.id, member.id, leaderHeaders),
      404,
      "NOT_FOUND",
    );
  });

  it("cho tự rời, giữ ELIGIBLE nếu vẫn đủ QT3 và cho gia nhập lại bằng API-24", async () => {
    const { team, teammate } = await fixture();
    const api = routes();
    const headers = await login(teammate);
    const previous = await membership(team.id, teammate.id);

    expect((await remove(api.remove, team.id, teammate.id, headers)).status).toBe(204);
    expect(
      await db.prisma.teamMember.findUniqueOrThrow({ where: { id: previous.id } }),
    ).toMatchObject({
      leftAt: NOW,
      removedById: null,
    });
    expect(await db.prisma.team.findUniqueOrThrow({ where: { id: team.id } })).toMatchObject({
      status: "ELIGIBLE",
    });

    const rejoined = await call(api.join, "POST", "/teams/join", {}, headers, {
      inviteCode: "K7X-P3M",
    });
    expect(rejoined.status).toBe(200);
    expect(
      await db.prisma.teamMember.count({ where: { teamId: team.id, userId: teammate.id } }),
    ).toBe(2);
    expect(
      await db.prisma.teamMember.count({
        where: { teamId: team.id, userId: teammate.id, leftAt: null },
      }),
    ).toBe(1);
  });

  it("từ chối thiếu phiên, sai CSRF, thành viên thường thao tác hộ và người ngoài đội", async () => {
    const { team, leader, member, outsider } = await fixture();
    const api = routes();
    const leaderHeaders = await login(leader);
    const memberHeaders = await login(member);
    const outsiderHeaders = await login(outsider);

    await expectError(await remove(api.remove, team.id, member.id), 401, "UNAUTHENTICATED");
    await expectError(
      await remove(api.remove, team.id, member.id, { cookie: leaderHeaders.cookie }),
      403,
      "CSRF_INVALID",
    );
    await expectError(
      await remove(api.remove, team.id, outsider.id, outsiderHeaders),
      404,
      "NOT_FOUND",
    );
    await expectError(
      await remove(api.remove, team.id, leader.id, memberHeaders),
      403,
      "NOT_TEAM_LEADER",
    );
    await expectError(
      await transfer(api.transfer, team.id, outsider.id, memberHeaders),
      403,
      "NOT_TEAM_LEADER",
    );
    await expectError(
      await transfer(api.transfer, team.id, member.id, outsiderHeaders),
      404,
      "NOT_FOUND",
    );
    await expectError(
      await transfer(api.transfer, team.id, outsider.id, leaderHeaders),
      404,
      "NOT_FOUND",
    );
    await expectError(
      await transfer(api.transfer, team.id, leader.id.toUpperCase(), leaderHeaders),
      400,
      "VALIDATION_ERROR",
    );
    await expectError(await remove(api.remove, team.id, leader.id, leaderHeaders), 409, "CONFLICT");

    await db.prisma.user.update({ where: { id: leader.id }, data: { accountStatus: "SUSPENDED" } });
    await expectError(
      await transfer(api.transfer, team.id, member.id, leaderHeaders),
      403,
      "ACCOUNT_SUSPENDED",
    );
    expect(await db.prisma.teamMember.count({ where: { teamId: team.id, leftAt: null } })).toBe(3);
  });

  it("chuyển quyền, giữ bản chính thức rồi cho Trưởng nhóm cũ rời đội trước hạn", async () => {
    const { team, competition, round, leader, member } = await fixture();
    await db.prisma.competition.update({
      where: { id: competition.id },
      data: { registrationDeadline: new Date(NOW.getTime() - 1) },
    });
    const official = await db.prisma.submission.create({
      data: {
        teamId: team.id,
        roundId: round.id,
        status: "SUBMITTED",
        currentVersionNo: 1,
        submittedVersionNo: 1,
        submittedById: leader.id,
        submittedAt: NOW,
        versions: {
          create: {
            versionNo: 1,
            source: "OFFICIAL",
            content: { linksSnapshot: [], filesSnapshot: [] },
            createdById: leader.id,
          },
        },
      },
      include: { versions: true },
    });

    const api = routes();
    const headers = await login(leader);
    const response = await transfer(api.transfer, team.id, member.id.toUpperCase(), headers);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ teamId: team.id, leaderUserId: member.id });
    expect(await membership(team.id, leader.id)).toMatchObject({ role: "MEMBER", leftAt: null });
    expect(await membership(team.id, member.id)).toMatchObject({ role: "LEADER", leftAt: null });
    await expectError(
      await transfer(api.transfer, team.id, member.id, headers),
      403,
      "NOT_TEAM_LEADER",
    );
    expect((await remove(api.remove, team.id, leader.id, headers)).status).toBe(204);
    expect(
      await db.prisma.submission.findUniqueOrThrow({
        where: { id: official.id },
        include: { versions: true },
      }),
    ).toEqual(official);
    await expectError(
      await transfer(api.transfer, team.id, leader.id, await login(member)),
      404,
      "NOT_FOUND",
    );
  });

  it("đội chỉ còn Trưởng nhóm: rời đi thì đội rút, đóng mã mời, tin tuyển, đơn và vào được đội khác (T-117)", async () => {
    const { competition, team, leader, member, teammate, outsider } = await fixture();
    const api = routes();
    const headers = await login(leader);
    await expectError(await remove(api.remove, team.id, leader.id, headers), 409, "CONFLICT");
    for (const { id } of [member, teammate]) {
      expect((await remove(api.remove, team.id, id, headers)).status).toBe(204);
    }
    const recruitment = await db.prisma.teamRecruitment.create({
      data: {
        teamId: team.id,
        createdById: leader.id,
        description: "Cần thêm bạn làm khảo sát.",
        neededAxis: "PEOPLE_EXPERIENCE",
        slots: 1,
        applyDeadline: new Date(NOW.getTime() + 30_000),
      },
    });
    const application = await db.prisma.teamApplication.create({
      data: { recruitmentId: recruitment.id, teamId: team.id, applicantId: outsider.id },
    });

    expect((await remove(api.remove, team.id, leader.id, headers)).status).toBe(204);

    expect(await membership(team.id, leader.id)).toMatchObject({ leftAt: NOW, removedById: null });
    expect(await db.prisma.team.findUniqueOrThrow({ where: { id: team.id } })).toMatchObject({
      status: "WITHDRAWN",
      inviteCode: null,
      inviteLinkTokenHash: null,
      inviteExpiresAt: null,
    });
    expect(
      await db.prisma.teamRecruitment.findUniqueOrThrow({ where: { id: recruitment.id } }),
    ).toMatchObject({ status: "CLOSED", closedReason: "TEAM_WITHDRAWN" });
    expect(
      await db.prisma.teamApplication.findUniqueOrThrow({ where: { id: application.id } }),
    ).toMatchObject({ status: "CANCELLED", decidedAt: NOW });

    const other = await db.prisma.team.create({
      data: {
        competitionId: competition.id,
        name: "Đội khác",
        source: "DIRECT",
        inviteCode: "ABCD23",
        inviteExpiresAt: DEADLINE,
      },
    });
    const joined = await call(api.join, "POST", "/teams/join", {}, headers, {
      inviteCode: "ABC-D23",
    });
    expect(joined.status).toBe(200);
    expect(await joined.json()).toMatchObject({ teamId: other.id });
  });

  it("rút đội một người rồi thì lập được đội mới, tên đội cũ vẫn được giữ (T-117)", async () => {
    const { competition, team, leader, member, teammate } = await fixture();
    const api = routes();
    const headers = await login(leader);
    const create = (name: string) =>
      call(api.create, "POST", "/teams", {}, headers, { competitionId: competition.id, name });
    await expectError(await create("Đội mới"), 409, "ALREADY_IN_TEAM");
    for (const { id } of [member, teammate, leader]) {
      expect((await remove(api.remove, team.id, id, headers)).status).toBe(204);
    }

    expect((await create(team.name)).status).toBe(409);
    const created = await create("Đội mới");
    expect(created.status).toBe(201);
    const { teamId } = (await created.json()) as { teamId: string };
    expect(teamId).not.toBe(team.id);
    expect(await membership(teamId, leader.id)).toMatchObject({ role: "LEADER", leftAt: null });
  });

  it("hết hạn đăng ký thì vẫn rời được đội nhưng không lập hay vào đội khác được (T-117)", async () => {
    const { competition, team, leader, member, teammate } = await fixture();
    const late = new Date(competition.registrationDeadline.getTime() + 1);
    const api = routes(() => late);
    const headers = await login(leader);
    for (const { id } of [member, teammate, leader]) {
      expect((await remove(api.remove, team.id, id, headers)).status).toBe(204);
    }
    await db.prisma.team.create({
      data: {
        competitionId: competition.id,
        name: "Đội khác",
        source: "DIRECT",
        inviteCode: "ABCD23",
        inviteExpiresAt: DEADLINE,
      },
    });

    await expectError(
      await call(api.create, "POST", "/teams", {}, headers, {
        competitionId: competition.id,
        name: "Đội mới",
      }),
      409,
      "ROUND_NOT_OPEN",
    );
    await expectError(
      await call(api.join, "POST", "/teams/join", {}, headers, { inviteCode: "ABC-D23" }),
      409,
      "DEADLINE_PASSED",
    );
  });

  it("đội một người còn lịch hẹn Cố vấn sắp tới thì phải hủy lịch trước khi rút (T-117)", async () => {
    const { competition, round, team, leader, member, teammate, outsider } = await fixture();
    const api = routes();
    const headers = await login(leader);
    for (const { id } of [member, teammate]) await remove(api.remove, team.id, id, headers);
    const slot = await db.prisma.mentorSlot.create({
      data: {
        competitionId: competition.id,
        mentorId: outsider.id,
        startsAt: new Date(NOW.getTime() + 3_600_000),
        endsAt: new Date(NOW.getTime() + 5_400_000),
      },
    });
    const booking = await db.prisma.mentorBooking.create({
      data: { slotId: slot.id, teamId: team.id, roundId: round.id, bookedById: leader.id },
    });
    await expectError(await remove(api.remove, team.id, leader.id, headers), 409, "CONFLICT");
    expect(await membership(team.id, leader.id)).toMatchObject({ leftAt: null });

    await db.prisma.mentorBooking.update({
      where: { id: booking.id },
      data: { status: "CANCELLED" },
    });
    expect((await remove(api.remove, team.id, leader.id, headers)).status).toBe(204);
  });

  it.each([
    { competitionStatus: "PUBLISHED", roundStatus: "OPEN", afterDeadline: true },
    { competitionStatus: "PUBLISHED", roundStatus: "CLOSED", afterDeadline: false },
    { competitionStatus: "JUDGING", roundStatus: "OPEN", afterDeadline: false },
  ])("chặn cả hai API khi cổng nộp đã khóa (%o)", async ({ afterDeadline, ...statuses }) => {
    const { team, leader, member } = await fixture(statuses);
    const api = routes(() => (afterDeadline ? new Date(DEADLINE.getTime() + 1) : NOW));
    const headers = await login(leader);
    await expectError(
      await remove(api.remove, team.id, member.id, headers),
      409,
      "DEADLINE_PASSED",
    );
    await expectError(
      await transfer(api.transfer, team.id, member.id, headers),
      409,
      "DEADLINE_PASSED",
    );
    expect(await membership(team.id, member.id)).toMatchObject({ role: "MEMBER", leftAt: null });
  });

  it("từ chối chuyển giao nếu người nhận đã bị đình chỉ", async () => {
    const { team, leader, member } = await fixture();
    const api = routes();
    const headers = await login(leader);
    await lockAccount(db.prisma, member.id, NOW);

    await expectError(await transfer(api.transfer, team.id, member.id, headers), 409, "CONFLICT");
    expect(await membership(team.id, leader.id)).toMatchObject({ role: "LEADER", leftAt: null });
    expect(await membership(team.id, member.id)).toMatchObject({ role: "MEMBER", leftAt: null });
  });

  it("giữ Trưởng nhóm cũ khi người nhận bị đình chỉ trong lúc chờ khóa tài khoản", async () => {
    const { team, leader, member } = await fixture();
    const api = routes();
    const headers = await login(leader);
    const key = userAdvisoryLockKey(member.id);

    const { suspension, pending } = await db.prisma.$transaction(async (tx) => {
      await lockUserIdentityForUpdate(tx, member.id);

      // Xếp giao dịch đình chỉ vào hàng đợi khóa trước yêu cầu chuyển giao.
      const suspension = lockAccount(db.prisma, member.id, NOW);
      await waitForLockWaiters(key);
      const pending = transfer(api.transfer, team.id, member.id, headers);
      await waitForLockWaiters(key, 2);
      return { suspension, pending };
    });

    await suspension;
    await expectError(await pending, 409, "CONFLICT");
    expect(await membership(team.id, leader.id)).toMatchObject({ role: "LEADER", leftAt: null });
    expect(await membership(team.id, member.id)).toMatchObject({ role: "MEMBER", leftAt: null });
  });

  it("chỉ một trong hai yêu cầu chuyển giao đồng thời thành công", async () => {
    const { team, leader, member, teammate } = await fixture();
    const api = routes();
    const headers = await login(leader);
    const results = await Promise.all([
      transfer(api.transfer, team.id, member.id, headers),
      transfer(api.transfer, team.id, teammate.id, headers),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 403]);
    const winner = results.find((result) => result.status === 200);
    const activeLeaders = await db.prisma.teamMember.findMany({
      where: { teamId: team.id, role: "LEADER", leftAt: null },
      select: { userId: true },
    });
    expect(activeLeaders).toEqual([{ userId: winner === results[0] ? member.id : teammate.id }]);
    expect(await membership(team.id, leader.id)).toMatchObject({ role: "MEMBER" });
  });

  it("kiểm lại đồng hồ sau khi chờ khóa đội", async () => {
    const { team, leader, member } = await fixture();
    let clock = NOW;
    const api = routes(() => clock);
    const headers = await login(leader);
    const { pending } = await db.prisma.$transaction(async (tx) => {
      await lockTeamForUpdate(tx, team.id);
      const pending = remove(api.remove, team.id, member.id, headers);
      await waitForLockWaiters(teamAdvisoryLockKey(team.id));
      clock = new Date(DEADLINE.getTime() + 1);
      return { pending };
    });
    await expectError(await pending, 409, "DEADLINE_PASSED");
    expect(await membership(team.id, member.id)).toMatchObject({ leftAt: null });
  });

  it("tuần tự hóa loại thành viên với gia nhập đội và tính QT3 theo danh sách cuối", async () => {
    const { team, leader, member, outsider } = await fixture();
    const api = routes();
    const [leaderHeaders, outsiderHeaders] = await Promise.all([login(leader), login(outsider)]);
    const key = teamAdvisoryLockKey(team.id);
    const { removal, join } = await db.prisma.$transaction(async (tx) => {
      await lockTeamForUpdate(tx, team.id);
      const removal = remove(api.remove, team.id, member.id, leaderHeaders);
      await waitForLockWaiters(key);
      const join = call(api.join, "POST", "/teams/join", {}, outsiderHeaders, {
        inviteCode: "K7X-P3M",
      });
      await waitForLockWaiters(key, 2);
      return { removal, join };
    });

    expect((await removal).status).toBe(204);
    const joined = await join;
    expect(joined.status).toBe(200);
    expect(await joined.json()).toEqual({ teamId: team.id, status: "ELIGIBLE" });
    expect(await db.prisma.teamMember.count({ where: { teamId: team.id, leftAt: null } })).toBe(3);
  });

  it("autosave và khởi tạo hồ sơ kiểm lại quyền sau khi bị loại", async () => {
    const { team, round, leader, member } = await fixture();
    const submission = await db.prisma.submission.create({
      data: { teamId: team.id, roundId: round.id },
    });
    const api = routes();
    const [leaderHeaders, memberHeaders] = await Promise.all([login(leader), login(member)]);
    const submissionLock = `ud_nexus:submission:${submission.id}`;
    const { removal, save, init } = await db.prisma.$transaction(async (tx) => {
      await lockSubmissionForUpdate(tx, submission.id);
      const removal = remove(api.remove, team.id, member.id, leaderHeaders);
      await waitForLockWaiters(submissionLock);
      const save = call(
        api.save,
        "PATCH",
        `/submissions/${submission.id}/draft`,
        { submissionId: submission.id },
        memberHeaders,
        { baseVersion: 0, fields: { summary: "Nháp đang chờ" } },
      );
      await waitForLockWaiters(submissionLock, 2);
      const init = call(
        api.init,
        "POST",
        `/teams/${team.id}/rounds/${round.id}/submission`,
        { teamId: team.id, roundId: round.id },
        memberHeaders,
      );
      // API-167 waits for the competition row held by removal before reaching the team lock.
      // countLockQueue includes the transactionid waiters blocked by the removal transaction.
      await waitForLockWaiters(submissionLock, 3);
      return { removal, save, init };
    });

    expect((await removal).status).toBe(204);
    await expectError(await save, 404, "NOT_FOUND");
    await expectError(await init, 404, "NOT_FOUND");
    const remainingSave = await call(
      api.save,
      "PATCH",
      `/submissions/${submission.id}/draft`,
      { submissionId: submission.id },
      leaderHeaders,
      { baseVersion: 0, fields: { summary: "Nháp của đội" } },
    );
    expect(remainingSave.status).toBe(200);
    expect(await remainingSave.json()).toEqual({ version: 1 });
    expect(
      await db.prisma.submissionVersion.count({ where: { submissionId: submission.id } }),
    ).toBe(1);
  });
});
