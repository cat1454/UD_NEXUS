// Test tích hợp API-24 và API-25 trên PostgreSQL 17 + Redis thật (U06, QT1, QT3, QT7, T-022).
// Bao phủ: chuẩn hóa mã ('k7x p3m' -> K7X-P3M), gia nhập bằng mã/đường dẫn, QT3 RECRUITING -> ELIGIBLE,
// tương thích API-22, báo Trưởng nhóm, mã sai/hết hạn/hết hạn đăng ký/WITHDRAWN/TEAM_FULL/ALREADY_IN_TEAM,
// rate limit trượt 10 sai/giờ/tài khoản & 30 sai/giờ/IP + Retry-After + chống giả X-Forwarded-For,
// race condition đồng thời (20 request sai, tranh chỗ cuối, 1 người vào 2 đội, đua với API-23) và rollback.
import { randomUUID } from "node:crypto";

import {
  CONSENT_POLICY_VERSION,
  readRedisUrl,
  teamInviteIpRateLimitKey,
  teamInviteUserRateLimitKey,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import Redis from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { updateStudentIdentityEndpoint } from "@/lib/me/endpoints";
import { createUpdateStudentIdentityHandler } from "@/lib/me/handlers";
import { readClientIpSource, type ClientIpSource } from "@/lib/security/client-ip";

import {
  createTeamEndpoint,
  getTeamSpaceEndpoint,
  joinTeamByCodeEndpoint,
  joinTeamByLinkEndpoint,
  regenerateTeamInviteCodeEndpoint,
} from "./endpoints";
import {
  TEAM_MEMBER_JOINED_EVENT_TYPE,
  buildTeamMemberJoinedIdempotencyKey,
  createCreateTeamHandler,
  createGetTeamSpaceHandler,
  createJoinTeamByCodeHandler,
  createJoinTeamByLinkHandler,
  createRegenerateTeamInviteCodeHandler,
  type TeamJoinDeps,
  type TeamsDeps,
} from "./handlers";
import { generateTeamInviteCredentials, hashInviteLinkToken } from "./invite-crypto";
import { createRedisTeamInviteRateLimiter } from "./invite-rate-limit";
import {
  lockTeamForUpdate,
  lockUserIdentityForUpdate,
  teamAdvisoryLockKey,
  userAdvisoryLockKey,
} from "./lock";

const NOW = new Date("2026-12-15T10:00:00.000Z");
const WEB_ORIGIN = "http://localhost:3000";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;
const trackedRedisKeys = new Set<string>();

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t022");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
}, 120_000);

beforeEach(async () => {
  await db.reset();
  if (trackedRedisKeys.size > 0) {
    await redis.del(...trackedRedisKeys);
    trackedRedisKeys.clear();
  }
});

afterAll(async () => {
  if (trackedRedisKeys.size > 0) {
    await redis.del(...trackedRedisKeys);
    trackedRedisKeys.clear();
  }
  await redis?.quit();
  await db?.drop();
});

function trackRateLimit(userId: string, ip: string): void {
  trackedRedisKeys.add(teamInviteUserRateLimitKey(userId));
  trackedRedisKeys.add(teamInviteIpRateLimitKey(ip));
}

function buildRoutes(
  options: {
    prisma?: TeamsDeps["prisma"];
    now?: () => Date;
    generateInvite?: TeamsDeps["generateInvite"];
    clientIpSource?: ClientIpSource;
    rateLimit?: { userLimit?: number; ipLimit?: number; windowSeconds?: number };
  } = {},
) {
  const prismaFn = options.prisma ?? (() => db.prisma);
  const nowFn = options.now ?? (() => NOW);
  const limiter = createRedisTeamInviteRateLimiter(redis, options.rateLimit);
  const ipSource: ClientIpSource = options.clientIpSource ?? { kind: "direct" };

  const teamDeps: TeamsDeps = {
    prisma: prismaFn,
    generateInvite: options.generateInvite ?? generateTeamInviteCredentials,
    webOrigin: () => WEB_ORIGIN,
    inviteTtlDays: () => 7,
    now: nowFn,
  };
  const joinDeps: TeamJoinDeps = {
    prisma: prismaFn,
    now: nowFn,
    inviteRateLimiter: () => limiter,
    clientIpSource: () => ipSource,
  };

  return {
    postTeam: apiRoute(createTeamEndpoint, createCreateTeamHandler(teamDeps)),
    getTeam: apiRoute(getTeamSpaceEndpoint, createGetTeamSpaceHandler(teamDeps)),
    rotateCode: apiRoute(
      regenerateTeamInviteCodeEndpoint,
      createRegenerateTeamInviteCodeHandler(teamDeps),
    ),
    joinByCode: apiRoute(joinTeamByCodeEndpoint, createJoinTeamByCodeHandler(joinDeps)),
    joinByLink: apiRoute(joinTeamByLinkEndpoint, createJoinTeamByLinkHandler(joinDeps)),
    updateIdentity: apiRoute(
      updateStudentIdentityEndpoint,
      createUpdateStudentIdentityHandler({ prisma: prismaFn, now: nowFn }),
    ),
  };
}

async function loginAs(user: { id: string; systemRole: string }, now: Date = NOW) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t022",
    now,
  });
  const csrf = deriveCsrfToken(session.token);
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    csrf,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: csrf,
      "content-type": "application/json",
    },
  };
}

let compSeq = 0;

async function createCompetition(
  overrides: {
    status?: string;
    registrationDeadline?: Date;
    minTeamSize?: number;
    maxTeamSize?: number;
    minUniversities?: number;
    roundStatus?: string;
  } = {},
) {
  compSeq += 1;
  const hostUni = await factories.university();
  const organizer = await factories.user({
    systemRole: "STAFF",
    universityId: hostUni.id,
    verificationStatus: "DOMAIN_VERIFIED",
    verifiedAt: NOW,
  });
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: hostUni.id,
      name: `BTC T022 ${compSeq}`,
      unitType: "CLUB",
      contactUserId: organizer.id,
      status: "APPROVED",
      contactName: "BTC",
      contactEmail: `btc-t022-${compSeq}@udn.vn`,
    },
  });
  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `comp-t022-${compSeq}-${randomUUID().slice(0, 8)}`,
      title: `Cuộc thi T-022 #${compSeq}`,
      template: "HACKATHON_48H",
      status: overrides.status ?? "PUBLISHED",
      registrationDeadline: overrides.registrationDeadline ?? new Date("2026-12-25T23:59:59.000Z"),
      minTeamSize: overrides.minTeamSize ?? 2,
      maxTeamSize: overrides.maxTeamSize ?? 3,
      minUniversities: overrides.minUniversities ?? 2,
      createdById: organizer.id,
    },
  });
  await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      status: overrides.roundStatus ?? "OPEN",
      opensAt: new Date("2026-12-10T00:00:00.000Z"),
      submissionDeadline: new Date("2026-12-30T23:59:59.000Z"),
    },
  });
  return competition;
}

async function createVerifiedStudent(universityId: string) {
  return factories.user({
    systemRole: "STUDENT",
    accountStatus: "ACTIVE",
    verificationStatus: "DOMAIN_VERIFIED",
    universityId,
    verifiedAt: NOW,
  });
}

describe("API-24 & API-25: Gia nhập đội bằng mã mời và đường dẫn mời (T-022)", () => {
  it("chuẩn hóa mã mời ('k7x p3m' khớp K7X-P3M, O->0, I/L->1), chuyển QT3 RECRUITING -> ELIGIBLE, báo Trưởng nhóm và tương thích API-22", async () => {
    const uniDut = await factories.university();
    const uniDue = await factories.university();
    const leader = await createVerifiedStudent(uniDut.id);
    const joiner = await createVerifiedStudent(uniDue.id);
    const competition = await createCompetition({
      minTeamSize: 2,
      maxTeamSize: 3,
      minUniversities: 2,
    });

    const routes = buildRoutes({
      generateInvite: () => ({
        rawCode: "K7XP3M",
        rawToken: "token-k7xp3m-128bit",
        tokenHash: hashInviteLinkToken("token-k7xp3m-128bit"),
      }),
    });

    const leaderAuth = await loginAs(leader);
    const joinerAuth = await loginAs(joiner);
    const createRes = await routes.postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội K7X" }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as {
      teamId: string;
      status: string;
      inviteCode: string;
    };
    expect(created.status).toBe("RECRUITING");
    expect(created.inviteCode).toBe("K7X-P3M");

    const clientIp = "203.0.113.10";
    trackRateLimit(joiner.id, clientIp);

    // Nhập 'k7x p3m' (chữ thường + dấu cách) khớp đúng K7X-P3M.
    const joinRes = await routes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...joinerAuth.headers, "x-forwarded-for": clientIp },
        body: JSON.stringify({ inviteCode: "k7x p3m" }),
      }),
    );
    expect(joinRes.status).toBe(200);
    expect(await joinRes.json()).toEqual({ teamId: created.teamId, status: "ELIGIBLE" });

    // Kiểm tra DB: TeamMember MEMBER chụp đúng universityId và teams.status chuyển ELIGIBLE.
    const dbTeam = await db.prisma.team.findUniqueOrThrow({
      where: { id: created.teamId },
      include: { members: { where: { leftAt: null } } },
    });
    expect(dbTeam.status).toBe("ELIGIBLE");
    const joinedMember = dbTeam.members.find((m) => m.userId === joiner.id);
    expect(joinedMember).toMatchObject({
      role: "MEMBER",
      universityId: uniDue.id,
      competitionId: competition.id,
    });

    // Kiểm tra Outbox ghi đúng 1 sự kiện team.member_joined trong transaction, payload chỉ gồm 4 id/thời điểm, không rò rỉ mã mời/token/IP.
    const outboxEvents = await db.prisma.outboxEvent.findMany({
      where: { aggregateId: created.teamId },
    });
    expect(outboxEvents).toHaveLength(1);
    const outboxEvent = outboxEvents[0]!;
    expect(outboxEvent).toMatchObject({
      aggregateType: "team",
      aggregateId: created.teamId,
      eventType: TEAM_MEMBER_JOINED_EVENT_TYPE,
      status: "PENDING",
      idempotencyKey: buildTeamMemberJoinedIdempotencyKey(
        created.teamId,
        joiner.id,
        joinedMember!.id,
      ),
    });
    expect(outboxEvent.idempotencyKey.length).toBeLessThanOrEqual(100);
    expect(outboxEvent.payload).toEqual({
      teamId: created.teamId,
      userId: joiner.id,
      leaderUserId: leader.id,
      joinedAt: NOW.toISOString(),
    });
    expect(joinedMember!.joinedAt.toISOString()).toBe(
      (outboxEvent.payload as { joinedAt: string }).joinedAt,
    );

    // Kiểm tra tương thích API-22 sau khi thêm thành viên (Member thấy đội ELIGIBLE, invite = null, joinedAt đồng bộ Outbox).
    const spaceRes = await routes.getTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${created.teamId}`, {
        method: "GET",
        headers: { cookie: joinerAuth.cookie },
      }),
      { params: Promise.resolve({ teamId: created.teamId }) },
    );
    expect(spaceRes.status).toBe(200);
    const spaceBody = (await spaceRes.json()) as {
      status: string;
      myRole: string;
      invite: unknown;
      members: { userId: string; joinedAt: string }[];
      eligibility: { status: string; memberCount: number; universityCount: number };
    };
    expect(spaceBody.status).toBe("ELIGIBLE");
    expect(spaceBody.myRole).toBe("MEMBER");
    expect(spaceBody.invite).toBeNull();
    expect(spaceBody.members).toHaveLength(2);
    expect(spaceBody.members.find((m) => m.userId === joiner.id)?.joinedAt).toBe(NOW.toISOString());
    expect(spaceBody.eligibility).toMatchObject({
      status: "ELIGIBLE",
      memberCount: 2,
      universityCount: 2,
    });

    // Kiểm tra chuẩn hóa O->0, I/L->1 ở một đội khác có mã 01A1B0.
    const leader2 = await createVerifiedStudent(uniDut.id);
    const joiner2 = await createVerifiedStudent(uniDue.id);
    const comp2 = await createCompetition();
    const routes2 = buildRoutes({
      generateInvite: () => ({
        rawCode: "01A1B0",
        rawToken: "token-01a1b0-128bit",
        tokenHash: hashInviteLinkToken("token-01a1b0-128bit"),
      }),
    });
    const l2Auth = await loginAs(leader2);
    const j2Auth = await loginAs(joiner2);
    await routes2.postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: l2Auth.headers,
        body: JSON.stringify({ competitionId: comp2.id, name: "Đội O-I-L" }),
      }),
    );
    trackRateLimit(joiner2.id, clientIp);
    const oilRes = await routes2.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...j2Auth.headers, "x-forwarded-for": clientIp },
        body: JSON.stringify({ inviteCode: "o i a - l b O" }),
      }),
    );
    expect(oilRes.status).toBe(200);

    // Lượt nhập đúng đã hoàn trả chỗ trên Redis (không ghi nhận là lần nhập sai).
    expect(await redis.zcard(teamInviteUserRateLimitKey(joiner.id))).toBe(0);
    expect(await redis.zcard(teamInviteIpRateLimitKey(clientIp))).toBe(0);
  });

  it("API-25 gia nhập bằng đường dẫn mời 128 bit (/teams/join?token=...), giữ RECRUITING khi cùng trường rồi lên ELIGIBLE khi đủ liên trường", async () => {
    const uniDut = await factories.university();
    const uniVku = await factories.university();
    const leader = await createVerifiedStudent(uniDut.id);
    const sameSchoolJoiner = await createVerifiedStudent(uniDut.id);
    const otherSchoolJoiner = await createVerifiedStudent(uniVku.id);
    const competition = await createCompetition({
      minTeamSize: 2,
      maxTeamSize: 3,
      minUniversities: 2,
    });

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const routes = buildRoutes();

    const leaderAuth = await loginAs(leader);
    const createRes = await routes.postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ competitionId: competition.id, name: "Đội Link 128b" }),
      }),
    );
    const created = (await createRes.json()) as { teamId: string; inviteLink: string };
    const linkUrl = new URL(created.inviteLink);
    expect(linkUrl.pathname).toBe("/teams/join");
    const rawToken = linkUrl.searchParams.get("token") ?? "";
    expect(rawToken.length).toBeGreaterThan(10);

    // Thành viên cùng trường gia nhập qua token -> 200, vẫn RECRUITING vì thiếu trường thứ 2 (QT3).
    const sameAuth = await loginAs(sameSchoolJoiner);
    const join1 = await routes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: sameAuth.headers,
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(join1.status).toBe(200);
    expect(await join1.json()).toEqual({ teamId: created.teamId, status: "RECRUITING" });

    // Thành viên khác trường gia nhập qua cùng token -> 200, chuyển sang ELIGIBLE.
    const otherAuth = await loginAs(otherSchoolJoiner);
    const join2 = await routes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: otherAuth.headers,
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(join2.status).toBe(200);
    expect(await join2.json()).toEqual({ teamId: created.teamId, status: "ELIGIBLE" });

    // Kiểm tra API-25 ghi đủ 2 sự kiện Outbox riêng biệt theo từng lượt gia nhập và không rò rỉ token.
    const linkMembers = await db.prisma.teamMember.findMany({
      where: { teamId: created.teamId, role: "MEMBER", leftAt: null },
    });
    const linkOutbox = await db.prisma.outboxEvent.findMany({
      where: { aggregateId: created.teamId },
      orderBy: { createdAt: "asc" },
    });
    expect(linkOutbox).toHaveLength(2);
    expect(new Set(linkOutbox.map((event) => event.idempotencyKey)).size).toBe(2);
    for (const member of linkMembers) {
      const matched = linkOutbox.find(
        (event) => (event.payload as { userId?: string }).userId === member.userId,
      );
      expect(matched).toBeDefined();
      expect(matched).toMatchObject({
        aggregateType: "team",
        aggregateId: created.teamId,
        eventType: TEAM_MEMBER_JOINED_EVENT_TYPE,
        status: "PENDING",
        idempotencyKey: buildTeamMemberJoinedIdempotencyKey(
          created.teamId,
          member.userId,
          member.id,
        ),
        payload: {
          teamId: created.teamId,
          userId: member.userId,
          leaderUserId: leader.id,
          joinedAt: NOW.toISOString(),
        },
      });
      expect(member.joinedAt.toISOString()).toBe(
        (matched!.payload as { joinedAt: string }).joinedAt,
      );
      expect(JSON.stringify(matched)).not.toContain(rawToken);
    }

    // Token lạ trả 409 INVITE_CODE_EXPIRED.
    const outsider = await createVerifiedStudent(uniVku.id);
    const outsiderAuth = await loginAs(outsider);
    const badTokenRes = await routes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: outsiderAuth.headers,
        body: JSON.stringify({ token: "totally-unknown-secret-token" }),
      }),
    );
    expect(badTokenRes.status).toBe(409);
    expect(((await badTokenRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );

    // Tuyệt đối không ghi log raw token.
    const allLogs = [
      ...infoSpy.mock.calls.flat().map(String),
      ...errorSpy.mock.calls.flat().map(String),
    ].join(" ");
    expect(allLogs).not.toContain(rawToken);
    expect(allLogs).not.toContain("totally-unknown-secret-token");
    infoSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("kiểm tra mã sai, mã/token hết hạn, đội WITHDRAWN, quá hạn đăng ký (DEADLINE_PASSED), QT1, SUSPENDED và vai trò", async () => {
    const uni1 = await factories.university();
    const uni2 = await factories.university();
    const leader = await createVerifiedStudent(uni1.id);
    const joiner = await createVerifiedStudent(uni2.id);
    const comp = await createCompetition({
      registrationDeadline: new Date("2026-12-20T00:00:00.000Z"),
    });
    const routes = buildRoutes();
    const leaderAuth = await loginAs(leader);
    const joinerAuth = await loginAs(joiner);

    const createRes = await routes.postTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams`, {
        method: "POST",
        headers: leaderAuth.headers,
        body: JSON.stringify({ competitionId: comp.id, name: "Đội Kiểm Lỗi" }),
      }),
    );
    const created = (await createRes.json()) as {
      teamId: string;
      inviteCode: string;
      inviteLink: string;
    };
    const rawToken = new URL(created.inviteLink).searchParams.get("token") ?? "";
    const clientIp = "203.0.113.11";
    trackRateLimit(joiner.id, clientIp);

    // 1. Mã sai định dạng & mã không tồn tại -> 409 INVITE_CODE_INVALID.
    for (const badCode of ["BAD!!!", "234-567"]) {
      const res = await routes.joinByCode(
        new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
          method: "POST",
          headers: { ...joinerAuth.headers, "x-forwarded-for": clientIp },
          body: JSON.stringify({ inviteCode: badCode }),
        }),
      );
      expect(res.status).toBe(409);
      expect(((await res.json()) as { errorCode: string }).errorCode).toBe("INVITE_CODE_INVALID");
    }

    // 2. Thiếu phiên (401), thiếu CSRF (403), thiếu định danh QT1 (403 STUDENT_IDENTITY_REQUIRED), STAFF (403 FORBIDDEN), SUSPENDED (403 ACCOUNT_SUSPENDED).
    const unauth = await routes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteCode: created.inviteCode }),
      }),
    );
    expect(unauth.status).toBe(401);

    const noCsrf = await routes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: { cookie: joinerAuth.cookie, "content-type": "application/json" },
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(noCsrf.status).toBe(403);
    expect(((await noCsrf.json()) as { errorCode: string }).errorCode).toBe("CSRF_INVALID");

    const noIdentity = await factories.user({
      systemRole: "STUDENT",
      universityId: null,
      studentCode: null,
      verificationStatus: "UNVERIFIED",
    });
    const staff = await factories.user({
      systemRole: "STAFF",
      universityId: uni2.id,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    });
    const suspended = await factories.user({
      systemRole: "STUDENT",
      accountStatus: "SUSPENDED",
      universityId: uni2.id,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    });
    const checks: Array<[{ id: string; systemRole: string }, string]> = [
      [noIdentity, "STUDENT_IDENTITY_REQUIRED"],
      [staff, "FORBIDDEN"],
      [suspended, "ACCOUNT_SUSPENDED"],
    ];
    for (const [user, expectedCode] of checks) {
      const auth = await loginAs(user);
      const rCode = await routes.joinByCode(
        new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
          method: "POST",
          headers: auth.headers,
          body: JSON.stringify({ inviteCode: created.inviteCode }),
        }),
      );
      expect(rCode.status).toBe(403);
      expect(((await rCode.json()) as { errorCode: string }).errorCode).toBe(expectedCode);

      const rLink = await routes.joinByLink(
        new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
          method: "POST",
          headers: auth.headers,
          body: JSON.stringify({ token: rawToken }),
        }),
      );
      expect(rLink.status).toBe(403);
      expect(((await rLink.json()) as { errorCode: string }).errorCode).toBe(expectedCode);
    }

    // 3. Quá hạn đăng ký (now > registrationDeadline, nhưng mã mời chưa hết hạn) -> 409 DEADLINE_PASSED.
    const afterRegTime = new Date("2026-12-20T00:00:01.000Z");
    const joinerAuthAfterReg = await loginAs(joiner, afterRegTime);
    const afterRegRoutes = buildRoutes({ now: () => afterRegTime });
    const regCodeRes = await afterRegRoutes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...joinerAuthAfterReg.headers, "x-forwarded-for": clientIp },
        body: JSON.stringify({ inviteCode: created.inviteCode }),
      }),
    );
    expect(regCodeRes.status).toBe(409);
    expect(((await regCodeRes.json()) as { errorCode: string }).errorCode).toBe("DEADLINE_PASSED");

    const regLinkRes = await afterRegRoutes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: joinerAuthAfterReg.headers,
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(regLinkRes.status).toBe(409);
    expect(((await regLinkRes.json()) as { errorCode: string }).errorCode).toBe("DEADLINE_PASSED");

    // 4. Hết hạn mã/đường dẫn mời (now >= inviteExpiresAt) -> 409 INVITE_CODE_EXPIRED.
    const expiredTime = new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000);
    const joinerAuthExpired = await loginAs(joiner, expiredTime);
    const expiredRoutes = buildRoutes({ now: () => expiredTime });
    const expCodeRes = await expiredRoutes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...joinerAuthExpired.headers, "x-forwarded-for": clientIp },
        body: JSON.stringify({ inviteCode: created.inviteCode }),
      }),
    );
    expect(expCodeRes.status).toBe(409);
    expect(((await expCodeRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );

    const expLinkRes = await expiredRoutes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: joinerAuthExpired.headers,
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(expLinkRes.status).toBe(409);
    expect(((await expLinkRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );

    // 5. Đội đã WITHDRAWN -> 409 INVITE_CODE_EXPIRED trên cả API-24 và API-25.
    await db.prisma.team.update({ where: { id: created.teamId }, data: { status: "WITHDRAWN" } });
    const withdrawnCodeRes = await routes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...joinerAuth.headers, "x-forwarded-for": clientIp },
        body: JSON.stringify({ inviteCode: created.inviteCode }),
      }),
    );
    expect(withdrawnCodeRes.status).toBe(409);
    expect(((await withdrawnCodeRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );

    const withdrawnRes = await routes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: joinerAuth.headers,
        body: JSON.stringify({ token: rawToken }),
      }),
    );
    expect(withdrawnRes.status).toBe(409);
    expect(((await withdrawnRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );
  });

  it("chặn TEAM_FULL và ALREADY_IN_TEAM trên cả API-24 và API-25", async () => {
    const uni1 = await factories.university();
    const uni2 = await factories.university();
    const leaderA = await createVerifiedStudent(uni1.id);
    const leaderB = await createVerifiedStudent(uni1.id);
    const memberA = await createVerifiedStudent(uni2.id);
    const latecomer = await createVerifiedStudent(uni2.id);
    const comp = await createCompetition({ minTeamSize: 2, maxTeamSize: 2, minUniversities: 2 });
    const routes = buildRoutes();

    const authLA = await loginAs(leaderA);
    const authLB = await loginAs(leaderB);
    const authMA = await loginAs(memberA);
    const authLate = await loginAs(latecomer);

    const teamA = (await (
      await routes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: authLA.headers,
          body: JSON.stringify({ competitionId: comp.id, name: "Đội Full A" }),
        }),
      )
    ).json()) as { teamId: string; inviteCode: string; inviteLink: string };
    const teamB = (await (
      await routes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: authLB.headers,
          body: JSON.stringify({ competitionId: comp.id, name: "Đội B" }),
        }),
      )
    ).json()) as { teamId: string; inviteCode: string; inviteLink: string };

    const tokenA = new URL(teamA.inviteLink).searchParams.get("token") ?? "";
    const tokenB = new URL(teamB.inviteLink).searchParams.get("token") ?? "";
    const ip = "203.0.113.20";
    trackRateLimit(memberA.id, ip);
    trackRateLimit(latecomer.id, ip);

    // memberA gia nhập đội A làm đội A đủ maxTeamSize = 2.
    const okJoin = await routes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...authMA.headers, "x-forwarded-for": ip },
        body: JSON.stringify({ inviteCode: teamA.inviteCode }),
      }),
    );
    expect(okJoin.status).toBe(200);

    // memberA thử gia nhập đội B trong cùng cuộc thi -> 409 ALREADY_IN_TEAM trên cả 2 API.
    const dupCode = await routes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...authMA.headers, "x-forwarded-for": ip },
        body: JSON.stringify({ inviteCode: teamB.inviteCode }),
      }),
    );
    expect(dupCode.status).toBe(409);
    expect(((await dupCode.json()) as { errorCode: string }).errorCode).toBe("ALREADY_IN_TEAM");

    const dupLink = await routes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: authMA.headers,
        body: JSON.stringify({ token: tokenB }),
      }),
    );
    expect(dupLink.status).toBe(409);
    expect(((await dupLink.json()) as { errorCode: string }).errorCode).toBe("ALREADY_IN_TEAM");

    // latecomer thử vào đội A đã đủ người -> 409 TEAM_FULL trên cả 2 API.
    const fullCode = await routes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...authLate.headers, "x-forwarded-for": ip },
        body: JSON.stringify({ inviteCode: teamA.inviteCode }),
      }),
    );
    expect(fullCode.status).toBe(409);
    expect(((await fullCode.json()) as { errorCode: string }).errorCode).toBe("TEAM_FULL");

    const fullLink = await routes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: authLate.headers,
        body: JSON.stringify({ token: tokenA }),
      }),
    );
    expect(fullLink.status).toBe(409);
    expect(((await fullLink.json()) as { errorCode: string }).errorCode).toBe("TEAM_FULL");

    // Lỗi TEAM_FULL trên mã hợp lệ không bị tính là lần nhập mã sai.
    expect(await redis.zcard(teamInviteUserRateLimitKey(latecomer.id))).toBe(0);
    // ALREADY_IN_TEAM và TEAM_FULL trên cả API-24/25 không sinh thêm sự kiện Outbox.
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: teamA.teamId } })).toBe(1);
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: teamB.teamId } })).toBe(0);
  });

  it("Redis sliding window: giới hạn 10 lần sai/giờ/tài khoản, 30 lần sai/giờ/IP, chống giả X-Forwarded-For, trả Retry-After và mở lại sau cửa sổ", async () => {
    const uni = await factories.university();
    const attacker = await createVerifiedStudent(uni.id);
    const attackerAuth = await loginAs(attacker);

    // 1. 10 lần sai/tài khoản với nguồn forwarded (T-049): đổi phần tử giả bên trái X-Forwarded-For hoặc giả CF-Connecting-IP đều không né được giới hạn.
    const realIp = "198.51.100.77";
    const proxyIp = "10.0.0.5";
    trackRateLimit(attacker.id, realIp);
    const routes = buildRoutes({
      clientIpSource: readClientIpSource({
        CLIENT_IP_SOURCE: "forwarded",
        TRUSTED_PROXY_IPS: proxyIp,
      }),
    });

    for (let i = 0; i < 10; i += 1) {
      const res = await routes.joinByCode(
        new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
          method: "POST",
          headers: {
            ...attackerAuth.headers,
            // Client cố tình gửi IP giả ở đầu X-Forwarded-For và giả CF-Connecting-IP ở mỗi request.
            "cf-connecting-ip": `6.6.6.${i}`,
            "x-forwarded-for": `1.2.3.${i}, ${realIp}, ${proxyIp}`,
          },
          body: JSON.stringify({ inviteCode: "234-567" }),
        }),
      );
      expect(res.status).toBe(409);
    }

    // Lần thứ 11 bị chặn 429 RATE_LIMITED kèm retryAfterSeconds và header Retry-After.
    const blockedByUser = await routes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: {
          ...attackerAuth.headers,
          "x-forwarded-for": `9.9.9.9, ${realIp}, ${proxyIp}`,
        },
        body: JSON.stringify({ inviteCode: "234-567" }),
      }),
    );
    expect(blockedByUser.status).toBe(429);
    const retryHeader = Number(blockedByUser.headers.get("retry-after"));
    expect(retryHeader).toBeGreaterThan(0);
    expect(retryHeader).toBeLessThanOrEqual(3600);
    const blockedBody = (await blockedByUser.json()) as {
      errorCode: string;
      details: { retryAfterSeconds: number };
    };
    expect(blockedBody.errorCode).toBe("RATE_LIMITED");
    expect(blockedBody.details.retryAfterSeconds).toBe(retryHeader);

    // 2. 30 lần sai/IP trên nhiều tài khoản khác nhau cùng IP thật (dù giả X-Forwarded-For bên trái):
    // 10 lần từ attacker đã tính vào realIp; thêm 2 tài khoản nữa mỗi người sai 10 lần -> đủ 30 lần/IP.
    for (let u = 0; u < 2; u += 1) {
      const bot = await createVerifiedStudent(uni.id);
      const botAuth = await loginAs(bot);
      trackRateLimit(bot.id, realIp);
      for (let i = 0; i < 10; i += 1) {
        const res = await routes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: {
              ...botAuth.headers,
              "x-forwarded-for": `5.5.${u}.${i}, ${realIp}, ${proxyIp}`,
            },
            body: JSON.stringify({ inviteCode: "234-567" }),
          }),
        );
        expect(res.status).toBe(409);
      }
    }

    // Tài khoản thứ 4 hoàn toàn mới nhưng cùng IP thật -> chạm ngưỡng 30/giờ/IP -> 429 RATE_LIMITED!
    const fourthUser = await createVerifiedStudent(uni.id);
    const fourthAuth = await loginAs(fourthUser);
    trackRateLimit(fourthUser.id, realIp);
    const blockedByIp = await routes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: {
          ...fourthAuth.headers,
          "x-forwarded-for": `7.7.7.7, ${realIp}, ${proxyIp}`,
        },
        body: JSON.stringify({ inviteCode: "234-567" }),
      }),
    );
    expect(blockedByIp.status).toBe(429);
    expect(Number(blockedByIp.headers.get("retry-after"))).toBeGreaterThan(0);

    // 3. Cửa sổ trượt mở lại sau khi hết windowSeconds (dùng cửa sổ 1 giây để kiểm chứng thực tế trên Redis).
    const shortUser = await createVerifiedStudent(uni.id);
    const shortAuth = await loginAs(shortUser);
    const shortIp = "198.51.100.88";
    trackRateLimit(shortUser.id, shortIp);
    const shortRoutes = buildRoutes({
      rateLimit: { userLimit: 2, ipLimit: 10, windowSeconds: 1 },
    });

    expect(
      (
        await shortRoutes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...shortAuth.headers, "x-forwarded-for": shortIp },
            body: JSON.stringify({ inviteCode: "234-567" }),
          }),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await shortRoutes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...shortAuth.headers, "x-forwarded-for": shortIp },
            body: JSON.stringify({ inviteCode: "234-567" }),
          }),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await shortRoutes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...shortAuth.headers, "x-forwarded-for": shortIp },
            body: JSON.stringify({ inviteCode: "234-567" }),
          }),
        )
      ).status,
    ).toBe(429);

    await new Promise((resolve) => setTimeout(resolve, 1100));

    // Sau khi hết cửa sổ 1 giây, tài khoản được thử lại.
    expect(
      (
        await shortRoutes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...shortAuth.headers, "x-forwarded-for": shortIp },
            body: JSON.stringify({ inviteCode: "234-567" }),
          }),
        )
      ).status,
    ).toBe(409);
  });

  it("xử lý đồng thời và transaction rollback: 20 request sai song song, tranh chỗ cuối, 1 người vào 2 đội, đua với API-23 và rollback DB", async () => {
    const uni1 = await factories.university();
    const uni2 = await factories.university();

    // A. 20 request nhập sai đồng thời từ cùng tài khoản (ngưỡng 10): đúng 10 trả 409, đúng 10 trả 429.
    const burstUser = await createVerifiedStudent(uni1.id);
    const burstAuth = await loginAs(burstUser);
    const burstIp = "203.0.113.90";
    trackRateLimit(burstUser.id, burstIp);
    const routes = buildRoutes();

    const burstResponses = await Promise.all(
      Array.from({ length: 20 }, () =>
        routes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...burstAuth.headers, "x-forwarded-for": burstIp },
            body: JSON.stringify({ inviteCode: "234-567" }),
          }),
        ),
      ),
    );
    expect(burstResponses.filter((r) => r.status === 409)).toHaveLength(10);
    expect(burstResponses.filter((r) => r.status === 429)).toHaveLength(10);

    // B. Hai sinh viên tranh vị trí cuối cùng (maxTeamSize = 2): đúng 1 trả 200, 1 trả 409 TEAM_FULL, tổng thành viên = 2.
    const compSlot = await createCompetition({
      minTeamSize: 2,
      maxTeamSize: 2,
      minUniversities: 2,
    });
    const slotLeader = await createVerifiedStudent(uni1.id);
    const racer1 = await createVerifiedStudent(uni2.id);
    const racer2 = await createVerifiedStudent(uni2.id);
    const slotTeam = (await (
      await routes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: (await loginAs(slotLeader)).headers,
          body: JSON.stringify({ competitionId: compSlot.id, name: "Đội Tranh Chỗ" }),
        }),
      )
    ).json()) as { teamId: string; inviteCode: string; inviteLink: string };

    const r1Auth = await loginAs(racer1);
    const r2Auth = await loginAs(racer2);
    const slotIp = "203.0.113.91";
    trackRateLimit(racer1.id, slotIp);
    trackRateLimit(racer2.id, slotIp);

    const [slotRes1, slotRes2] = await Promise.all([
      routes.joinByCode(
        new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
          method: "POST",
          headers: { ...r1Auth.headers, "x-forwarded-for": slotIp },
          body: JSON.stringify({ inviteCode: slotTeam.inviteCode }),
        }),
      ),
      routes.joinByCode(
        new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
          method: "POST",
          headers: { ...r2Auth.headers, "x-forwarded-for": slotIp },
          body: JSON.stringify({ inviteCode: slotTeam.inviteCode }),
        }),
      ),
    ]);
    expect([slotRes1.status, slotRes2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const slotLoser = slotRes1.status === 409 ? slotRes1 : slotRes2;
    const slotLoserId = slotRes1.status === 409 ? racer1.id : racer2.id;
    expect(((await slotLoser.json()) as { errorCode: string }).errorCode).toBe("TEAM_FULL");
    expect(
      await db.prisma.teamMember.count({ where: { teamId: slotTeam.teamId, leftAt: null } }),
    ).toBe(2);
    expect(
      (await db.prisma.team.findUniqueOrThrow({ where: { id: slotTeam.teamId } })).status,
    ).toBe("ELIGIBLE");
    expect(await redis.zcard(teamInviteUserRateLimitKey(slotLoserId))).toBe(0);

    // C. Một sinh viên gia nhập đồng thời 2 đội khác nhau trong cùng cuộc thi: đúng 1 trả 200, 1 trả 409 ALREADY_IN_TEAM.
    const compDual = await createCompetition({
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 2,
    });
    const lDual1 = await createVerifiedStudent(uni1.id);
    const lDual2 = await createVerifiedStudent(uni1.id);
    const dualJoiner = await createVerifiedStudent(uni2.id);
    const dualTeam1 = (await (
      await routes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: (await loginAs(lDual1)).headers,
          body: JSON.stringify({ competitionId: compDual.id, name: "Đội Song Hành 1" }),
        }),
      )
    ).json()) as { teamId: string; inviteLink: string };
    const dualTeam2 = (await (
      await routes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: (await loginAs(lDual2)).headers,
          body: JSON.stringify({ competitionId: compDual.id, name: "Đội Song Hành 2" }),
        }),
      )
    ).json()) as { teamId: string; inviteLink: string };
    const dualAuth = await loginAs(dualJoiner);

    const [dualRes1, dualRes2] = await Promise.all([
      routes.joinByLink(
        new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
          method: "POST",
          headers: dualAuth.headers,
          body: JSON.stringify({ token: new URL(dualTeam1.inviteLink).searchParams.get("token") }),
        }),
      ),
      routes.joinByLink(
        new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
          method: "POST",
          headers: dualAuth.headers,
          body: JSON.stringify({ token: new URL(dualTeam2.inviteLink).searchParams.get("token") }),
        }),
      ),
    ]);
    expect([dualRes1.status, dualRes2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    const dualLoser = dualRes1.status === 409 ? dualRes1 : dualRes2;
    expect(((await dualLoser.json()) as { errorCode: string }).errorCode).toBe("ALREADY_IN_TEAM");
    expect(
      await db.prisma.teamMember.count({
        where: { competitionId: compDual.id, userId: dualJoiner.id, leftAt: null },
      }),
    ).toBe(1);

    // D. Đua giữa gia nhập đội và API-23 tạo lại mã; sau khi xoay mã, mã cũ & token cũ chắc chắn bị từ chối.
    const compRot = await createCompetition({ minTeamSize: 2, maxTeamSize: 4, minUniversities: 2 });
    const rotLeader = await createVerifiedStudent(uni1.id);
    const rotJoiner1 = await createVerifiedStudent(uni2.id);
    const rotJoiner2 = await createVerifiedStudent(uni2.id);
    const rotLeaderAuth = await loginAs(rotLeader);
    const rotTeam = (await (
      await routes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: rotLeaderAuth.headers,
          body: JSON.stringify({ competitionId: compRot.id, name: "Đội Đua Xoay Mã" }),
        }),
      )
    ).json()) as { teamId: string; inviteCode: string; inviteLink: string };
    const oldToken = new URL(rotTeam.inviteLink).searchParams.get("token") ?? "";

    const [rotRes, raceJoinRes] = await Promise.all([
      routes.rotateCode(
        new Request(`${WEB_ORIGIN}/api/v1/teams/${rotTeam.teamId}/invite-code`, {
          method: "POST",
          headers: rotLeaderAuth.headers,
        }),
        { params: Promise.resolve({ teamId: rotTeam.teamId }) },
      ),
      routes.joinByLink(
        new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
          method: "POST",
          headers: (await loginAs(rotJoiner1)).headers,
          body: JSON.stringify({ token: oldToken }),
        }),
      ),
    ]);
    expect(rotRes.status).toBe(201);
    expect([200, 409]).toContain(raceJoinRes.status);
    if (raceJoinRes.status === 409) {
      expect(((await raceJoinRes.json()) as { errorCode: string }).errorCode).toBe(
        "INVITE_CODE_EXPIRED",
      );
    }

    // Sau khi API-23 đã commit, mã cũ và token cũ tuyệt đối không còn gia nhập được.
    const j2Auth = await loginAs(rotJoiner2);
    const rotIp = "203.0.113.92";
    trackRateLimit(rotJoiner2.id, rotIp);
    const staleCodeRes = await routes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...j2Auth.headers, "x-forwarded-for": rotIp },
        body: JSON.stringify({ inviteCode: rotTeam.inviteCode }),
      }),
    );
    expect(staleCodeRes.status).toBe(409);
    expect(((await staleCodeRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_INVALID",
    );

    const staleLinkRes = await routes.joinByLink(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
        method: "POST",
        headers: j2Auth.headers,
        body: JSON.stringify({ token: oldToken }),
      }),
    );
    expect(staleLinkRes.status).toBe(409);
    expect(((await staleLinkRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );

    // E. Transaction rollback khi bước cập nhật teams.status thất bại: không để lại TeamMember mồ côi.
    const compRb = await createCompetition({ minTeamSize: 2, maxTeamSize: 4, minUniversities: 2 });
    const rbLeader = await createVerifiedStudent(uni1.id);
    const rbJoiner = await createVerifiedStudent(uni2.id);
    const rbTeam = (await (
      await routes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: (await loginAs(rbLeader)).headers,
          body: JSON.stringify({ competitionId: compRb.id, name: "Đội Rollback Join" }),
        }),
      )
    ).json()) as { teamId: string; inviteCode: string };

    const failingPrisma = db.prisma.$extends({
      query: {
        team: {
          update() {
            return Promise.reject(new Error("Simulated team.update failure"));
          },
        },
      },
    }) as unknown as typeof db.prisma;

    const rbIp = "203.0.113.93";
    trackRateLimit(rbJoiner.id, rbIp);
    const rbRoutes = buildRoutes({ prisma: () => failingPrisma });
    const rbRes = await rbRoutes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...(await loginAs(rbJoiner)).headers, "x-forwarded-for": rbIp },
        body: JSON.stringify({ inviteCode: rbTeam.inviteCode }),
      }),
    );
    expect(rbRes.status).toBe(500);

    // Kiểm chứng rollback hoàn toàn: chỉ còn 1 thành viên (LEADER), teams.status vẫn RECRUITING, outbox trống, rate limit đã hoàn trả.
    const afterRbTeam = await db.prisma.team.findUniqueOrThrow({ where: { id: rbTeam.teamId } });
    expect(afterRbTeam.status).toBe("RECRUITING");
    expect(
      await db.prisma.teamMember.count({ where: { teamId: rbTeam.teamId, leftAt: null } }),
    ).toBe(1);
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: rbTeam.teamId } })).toBe(0);
    expect(await redis.zcard(teamInviteUserRateLimitKey(rbJoiner.id))).toBe(0);

    // F. Rollback toàn bộ khi bước enqueueEvent (outbox_events) lỗi DB: không để lại TeamMember hay cập nhật teams.status.
    const failingOutboxPrisma = db.prisma.$extends({
      query: {
        outboxEvent: {
          upsert() {
            return Promise.reject(new Error("Simulated outbox_events failure"));
          },
        },
      },
    }) as unknown as typeof db.prisma;
    const rbOutboxIp = "203.0.113.97";
    trackRateLimit(rbJoiner.id, rbOutboxIp);
    const rbOutboxRoutes = buildRoutes({ prisma: () => failingOutboxPrisma });
    const rbOutboxRes = await rbOutboxRoutes.joinByCode(
      new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: { ...(await loginAs(rbJoiner)).headers, "x-forwarded-for": rbOutboxIp },
        body: JSON.stringify({ inviteCode: rbTeam.inviteCode }),
      }),
    );
    expect(rbOutboxRes.status).toBe(500);
    expect((await db.prisma.team.findUniqueOrThrow({ where: { id: rbTeam.teamId } })).status).toBe(
      "RECRUITING",
    );
    expect(
      await db.prisma.teamMember.count({ where: { teamId: rbTeam.teamId, leftAt: null } }),
    ).toBe(1);
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: rbTeam.teamId } })).toBe(0);
    expect(await redis.zcard(teamInviteUserRateLimitKey(rbJoiner.id))).toBe(0);
  });

  async function countAdvisoryLockWaiters(lockKey: string): Promise<number> {
    const rows = await db.prisma.$queryRaw<Array<{ readonly waiters: number }>>`
    WITH target AS (
      SELECT hashtextextended(${lockKey}, 0) AS h
    )
    SELECT COUNT(*)::int AS waiters
    FROM pg_locks l, target t
    WHERE l.locktype = 'advisory'
      AND l.objsubid = 1
      AND l.granted = false
      AND l.classid = ((t.h >> 32) & x'ffffffff'::bigint)::oid
      AND l.objid = (t.h & x'ffffffff'::bigint)::oid
      AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
  `;
    return rows[0]?.waiters ?? 0;
  }

  async function waitForAdvisoryLockWaiters(
    lockKey: string,
    expectedWaiters = 1,
    timeoutMs = 5_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const waiters = await countAdvisoryLockWaiters(lockKey);
      if (waiters >= expectedWaiters) return;
      if (Date.now() >= deadline) {
        throw new Error(
          `Timeout chờ ${expectedWaiters} transaction đứng đợi khóa "${lockKey}" trên pg_locks (hiện có ${waiters}).`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }

  async function withHeldAdvisoryLock<T>(
    acquireLock: (tx: Prisma.TransactionClient) => Promise<void>,
    runWhileLocked: () => Promise<T>,
    onCommitWorkWhileHolding?: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<T> {
    let markLockHeld!: () => void;
    let failLockHeld!: (err: unknown) => void;
    const lockHeld = new Promise<void>((resolve, reject) => {
      markLockHeld = resolve;
      failLockHeld = reject;
    });
    let releaseLock!: () => void;
    const holdUntil = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    const holderTx = db.prisma
      .$transaction(async (tx) => {
        await acquireLock(tx);
        markLockHeld();
        await holdUntil;
        if (onCommitWorkWhileHolding !== undefined) {
          await onCommitWorkWhileHolding(tx);
        }
      })
      .catch((err) => {
        failLockHeld(err);
        throw err;
      });

    let runSucceeded = false;
    try {
      await lockHeld;
      const result = await runWhileLocked();
      runSucceeded = true;
      return result;
    } finally {
      releaseLock();
      if (runSucceeded) {
        await holderTx;
      } else {
        await holderTx.catch(() => {});
      }
    }
  }

  it("tất định dưới advisory lock: mã/token hết hạn trong lúc chờ khóa đội hoặc khóa tài khoản, và API-24 chờ khóa khi API-23 xoay vòng mã đều bị từ chối INVITE_CODE_EXPIRED", async () => {
    const uni1 = await factories.university();
    const uni2 = await factories.university();
    const comp = await createCompetition({ minTeamSize: 2, maxTeamSize: 4, minUniversities: 2 });

    // 1. Mã mời và đường dẫn mời hết hạn TRONG LÚC request đang chờ lockTeamForUpdate.
    const leaderExp = await createVerifiedStudent(uni1.id);
    const codeWaiter = await createVerifiedStudent(uni2.id);
    const linkWaiter = await createVerifiedStudent(uni2.id);
    let currentTime = new Date(NOW.getTime());
    const expRoutes = buildRoutes({
      now: () => currentTime,
    });

    const expTeam = (await (
      await expRoutes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: (await loginAs(leaderExp, currentTime)).headers,
          body: JSON.stringify({ competitionId: comp.id, name: "Đội Hết Hạn Khi Chờ Khóa" }),
        }),
      )
    ).json()) as {
      teamId: string;
      inviteCode: string;
      inviteLink: string;
      inviteExpiresAt: string;
    };
    const expToken = new URL(expTeam.inviteLink).searchParams.get("token") ?? "";
    const codeWaiterAuth = await loginAs(codeWaiter, currentTime);
    const linkWaiterAuth = await loginAs(linkWaiter, currentTime);
    const waiterIp = "203.0.113.95";
    trackRateLimit(codeWaiter.id, waiterIp);

    const { pendingCodeJoin, pendingLinkJoin } = await withHeldAdvisoryLock(
      (tx) => lockTeamForUpdate(tx, expTeam.teamId),
      async () => {
        // Hai request vượt qua requireSession và findFirst ở thời điểm còn hạn, rồi đứng chờ lockTeamForUpdate.
        const pendingCodeJoin = expRoutes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...codeWaiterAuth.headers, "x-forwarded-for": waiterIp },
            body: JSON.stringify({ inviteCode: expTeam.inviteCode }),
          }),
        );
        const pendingLinkJoin = expRoutes.joinByLink(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
            method: "POST",
            headers: linkWaiterAuth.headers,
            body: JSON.stringify({ token: expToken }),
          }),
        );

        await waitForAdvisoryLockWaiters(teamAdvisoryLockKey(expTeam.teamId), 2);
        currentTime = new Date(expTeam.inviteExpiresAt);
        return { pendingCodeJoin, pendingLinkJoin };
      },
    );

    const [expCodeRes, expLinkRes] = await Promise.all([pendingCodeJoin, pendingLinkJoin]);
    expect(expCodeRes.status).toBe(409);
    expect(((await expCodeRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );
    expect(expLinkRes.status).toBe(409);
    expect(((await expLinkRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );
    expect(
      await db.prisma.teamMember.count({ where: { teamId: expTeam.teamId, leftAt: null } }),
    ).toBe(1);
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: expTeam.teamId } })).toBe(0);
    expect(await redis.zcard(teamInviteUserRateLimitKey(codeWaiter.id))).toBe(1);

    // 2. Mã mời và đường dẫn mời hết hạn TRONG LÚC request đã qua lockTeamForUpdate và đang chờ lockUserIdentityForUpdate.
    const leaderUserLock = await createVerifiedStudent(uni1.id);
    const userLockCodeWaiter = await createVerifiedStudent(uni2.id);
    const userLockLinkWaiter = await createVerifiedStudent(uni2.id);
    let userLockTime = new Date(NOW.getTime());
    const userLockRoutes = buildRoutes({
      now: () => userLockTime,
    });

    const userLockTeam = (await (
      await userLockRoutes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: (await loginAs(leaderUserLock, userLockTime)).headers,
          body: JSON.stringify({ competitionId: comp.id, name: "Đội Hết Hạn Khi Chờ Khóa User" }),
        }),
      )
    ).json()) as {
      teamId: string;
      inviteCode: string;
      inviteLink: string;
      inviteExpiresAt: string;
    };
    const userLockToken = new URL(userLockTeam.inviteLink).searchParams.get("token") ?? "";
    const userLockCodeAuth = await loginAs(userLockCodeWaiter, userLockTime);
    const userLockLinkAuth = await loginAs(userLockLinkWaiter, userLockTime);
    const userLockIp = "203.0.113.94";
    trackRateLimit(userLockCodeWaiter.id, userLockIp);

    const { pendingJoin: pendingUserLockCodeJoin } = await withHeldAdvisoryLock(
      (tx) => lockUserIdentityForUpdate(tx, userLockCodeWaiter.id),
      async () => {
        const pendingJoin = userLockRoutes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...userLockCodeAuth.headers, "x-forwarded-for": userLockIp },
            body: JSON.stringify({ inviteCode: userLockTeam.inviteCode }),
          }),
        );
        await waitForAdvisoryLockWaiters(userAdvisoryLockKey(userLockCodeWaiter.id), 1);
        userLockTime = new Date(userLockTeam.inviteExpiresAt);
        return { pendingJoin };
      },
    );
    const userLockCodeRes = await pendingUserLockCodeJoin;
    expect(userLockCodeRes.status).toBe(409);
    expect(((await userLockCodeRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );

    // Đưa đồng hồ lùi về trước hạn để kiểm chứng riêng đường dẫn API-25 cũng bị chặn khi hết hạn lúc chờ khóa tài khoản.
    userLockTime = new Date(NOW.getTime());
    const { pendingJoin: pendingUserLockLinkJoin } = await withHeldAdvisoryLock(
      (tx) => lockUserIdentityForUpdate(tx, userLockLinkWaiter.id),
      async () => {
        const pendingJoin = userLockRoutes.joinByLink(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
            method: "POST",
            headers: userLockLinkAuth.headers,
            body: JSON.stringify({ token: userLockToken }),
          }),
        );
        await waitForAdvisoryLockWaiters(userAdvisoryLockKey(userLockLinkWaiter.id), 1);
        userLockTime = new Date(userLockTeam.inviteExpiresAt);
        return { pendingJoin };
      },
    );
    const userLockLinkRes = await pendingUserLockLinkJoin;
    expect(userLockLinkRes.status).toBe(409);
    expect(((await userLockLinkRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );
    expect(
      await db.prisma.teamMember.count({ where: { teamId: userLockTeam.teamId, leftAt: null } }),
    ).toBe(1);
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: userLockTeam.teamId } })).toBe(
      0,
    );
    expect(await redis.zcard(teamInviteUserRateLimitKey(userLockCodeWaiter.id))).toBe(1);

    // 3. API-24 vượt qua findFirst bằng mã cũ, đứng chờ khóa trong lúc API-23 xoay vòng mã mới -> 409 INVITE_CODE_EXPIRED.
    const leaderRot = await createVerifiedStudent(uni1.id);
    const rotWaiter = await createVerifiedStudent(uni2.id);
    const routes = buildRoutes();
    const rotLeaderAuth = await loginAs(leaderRot);
    const rotTeam = (await (
      await routes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: rotLeaderAuth.headers,
          body: JSON.stringify({ competitionId: comp.id, name: "Đội API24 Chờ Xoay Mã" }),
        }),
      )
    ).json()) as { teamId: string; inviteCode: string };

    const rotWaiterAuth = await loginAs(rotWaiter);
    const rotIp = "203.0.113.96";
    trackRateLimit(rotWaiter.id, rotIp);

    // Giữ khóa và xoay vòng mã ngay trong giao dịch khóa để API-24 tìm thấy mã cũ rồi phải chờ khóa.
    const { pendingJoin: pendingStaleCodeJoin } = await withHeldAdvisoryLock(
      (tx) => lockTeamForUpdate(tx, rotTeam.teamId),
      async () => {
        const pendingJoin = routes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...rotWaiterAuth.headers, "x-forwarded-for": rotIp },
            body: JSON.stringify({ inviteCode: rotTeam.inviteCode }),
          }),
        );
        await waitForAdvisoryLockWaiters(teamAdvisoryLockKey(rotTeam.teamId), 1);
        return { pendingJoin };
      },
      async (tx) => {
        const next = generateTeamInviteCredentials();
        await tx.team.update({
          where: { id: rotTeam.teamId },
          data: {
            inviteCode: next.rawCode,
            inviteLinkTokenHash: next.tokenHash,
          },
        });
      },
    );

    const staleJoinRes = await pendingStaleCodeJoin;
    expect(staleJoinRes.status).toBe(409);
    expect(((await staleJoinRes.json()) as { errorCode: string }).errorCode).toBe(
      "INVITE_CODE_EXPIRED",
    );
    expect(
      await db.prisma.teamMember.count({ where: { teamId: rotTeam.teamId, leftAt: null } }),
    ).toBe(1);
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: rotTeam.teamId } })).toBe(0);
    expect(await redis.zcard(teamInviteUserRateLimitKey(rotWaiter.id))).toBe(1);
  });

  it("nhất quán định danh với API-08 khi sinh viên đổi trường trong lúc API-24 và API-25 chờ khóa đội", async () => {
    const uniA = await factories.university();
    const uniB = await factories.university();
    const comp = await createCompetition({ minTeamSize: 2, maxTeamSize: 4, minUniversities: 2 });

    // 1. API-24: Trưởng nhóm ở uniA; SV ban đầu UNVERIFIED ở uniB (khác trường).
    // Trong lúc API-24 chờ khóa đội, API-08 đổi SV sang uniA -> sau khi nhả khóa, TeamMember/QT3/Outbox đều dùng trạng thái nhất quán (RECRUITING).
    const codeRoutes = buildRoutes();
    const codeLeader = await createVerifiedStudent(uniA.id);
    const codeTeam = (await (
      await codeRoutes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: (await loginAs(codeLeader)).headers,
          body: JSON.stringify({ competitionId: comp.id, name: "Đội Đua API-08 Mã" }),
        }),
      )
    ).json()) as { teamId: string; inviteCode: string };

    const codeJoiner = await factories.user({
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      verificationStatus: "UNVERIFIED",
      universityId: uniB.id,
      studentCode: "SV-RACE-CODE-01",
    });
    await db.prisma.consentRecord.create({
      data: {
        userId: codeJoiner.id,
        purpose: "STUDENT_CODE",
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: NOW,
      },
    });
    const codeJoinerAuth = await loginAs(codeJoiner);
    const codeIp = "203.0.113.97";
    trackRateLimit(codeJoiner.id, codeIp);

    const { pendingJoin: pendingCodeJoin } = await withHeldAdvisoryLock(
      (tx) => lockTeamForUpdate(tx, codeTeam.teamId),
      async () => {
        const pendingJoin = codeRoutes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...codeJoinerAuth.headers, "x-forwarded-for": codeIp },
            body: JSON.stringify({ inviteCode: codeTeam.inviteCode }),
          }),
        );
        await waitForAdvisoryLockWaiters(teamAdvisoryLockKey(codeTeam.teamId), 1);

        // API-08 chạy trong lúc API-24 chờ khóa đội, đổi trường từ uniB -> uniA (cùng trường Trưởng nhóm).
        const switchToUniARes = await codeRoutes.updateIdentity(
          new Request(`${WEB_ORIGIN}/api/v1/me/student-identity`, {
            method: "PUT",
            headers: codeJoinerAuth.headers,
            body: JSON.stringify({ universityId: uniA.id, studentCode: "SV-RACE-CODE-02" }),
          }),
        );
        expect(switchToUniARes.status).toBe(200);
        return { pendingJoin };
      },
    );

    const codeJoinRes = await pendingCodeJoin;
    expect(codeJoinRes.status).toBe(200);
    expect(await codeJoinRes.json()).toEqual({ teamId: codeTeam.teamId, status: "RECRUITING" });

    const codeMember = await db.prisma.teamMember.findFirstOrThrow({
      where: { teamId: codeTeam.teamId, userId: codeJoiner.id, leftAt: null },
    });
    expect(codeMember.universityId).toBe(uniA.id);
    expect(
      (await db.prisma.team.findUniqueOrThrow({ where: { id: codeTeam.teamId } })).status,
    ).toBe("RECRUITING");
    const codeOutbox = await db.prisma.outboxEvent.findMany({
      where: { aggregateId: codeTeam.teamId },
    });
    expect(codeOutbox).toHaveLength(1);
    expect(codeOutbox[0]).toMatchObject({
      aggregateType: "team",
      aggregateId: codeTeam.teamId,
      eventType: TEAM_MEMBER_JOINED_EVENT_TYPE,
      payload: {
        teamId: codeTeam.teamId,
        userId: codeJoiner.id,
        leaderUserId: codeLeader.id,
        joinedAt: NOW.toISOString(),
      },
    });
    expect(await redis.zcard(teamInviteUserRateLimitKey(codeJoiner.id))).toBe(0);

    // 2. API-25: SV ban đầu ở uniA (cùng trường Trưởng nhóm); trong lúc chờ khóa, API-08 đổi sang uniB (khác trường) -> ELIGIBLE.
    const linkRoutes = buildRoutes();
    const linkLeader = await createVerifiedStudent(uniA.id);
    const linkTeam = (await (
      await linkRoutes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: (await loginAs(linkLeader)).headers,
          body: JSON.stringify({ competitionId: comp.id, name: "Đội Đua API-08 Link" }),
        }),
      )
    ).json()) as { teamId: string; inviteLink: string };
    const rawToken = new URL(linkTeam.inviteLink).searchParams.get("token") ?? "";

    const linkJoiner = await factories.user({
      systemRole: "STUDENT",
      accountStatus: "ACTIVE",
      verificationStatus: "UNVERIFIED",
      universityId: uniA.id,
      studentCode: "SV-RACE-LINK-01",
    });
    await db.prisma.consentRecord.create({
      data: {
        userId: linkJoiner.id,
        purpose: "STUDENT_CODE",
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: NOW,
      },
    });
    const linkJoinerAuth = await loginAs(linkJoiner);

    const { pendingJoin: pendingLinkJoin } = await withHeldAdvisoryLock(
      (tx) => lockTeamForUpdate(tx, linkTeam.teamId),
      async () => {
        const pendingJoin = linkRoutes.joinByLink(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
            method: "POST",
            headers: linkJoinerAuth.headers,
            body: JSON.stringify({ token: rawToken }),
          }),
        );
        await waitForAdvisoryLockWaiters(teamAdvisoryLockKey(linkTeam.teamId), 1);

        const switchToUniBRes = await linkRoutes.updateIdentity(
          new Request(`${WEB_ORIGIN}/api/v1/me/student-identity`, {
            method: "PUT",
            headers: linkJoinerAuth.headers,
            body: JSON.stringify({ universityId: uniB.id, studentCode: "SV-RACE-LINK-02" }),
          }),
        );
        expect(switchToUniBRes.status).toBe(200);
        return { pendingJoin };
      },
    );

    const linkJoinRes = await pendingLinkJoin;
    expect(linkJoinRes.status).toBe(200);
    expect(await linkJoinRes.json()).toEqual({ teamId: linkTeam.teamId, status: "ELIGIBLE" });

    const linkMember = await db.prisma.teamMember.findFirstOrThrow({
      where: { teamId: linkTeam.teamId, userId: linkJoiner.id, leftAt: null },
    });
    expect(linkMember.universityId).toBe(uniB.id);
    expect(
      (await db.prisma.team.findUniqueOrThrow({ where: { id: linkTeam.teamId } })).status,
    ).toBe("ELIGIBLE");
    const linkOutbox = await db.prisma.outboxEvent.findMany({
      where: { aggregateId: linkTeam.teamId },
    });
    expect(linkOutbox).toHaveLength(1);
    expect(linkOutbox[0]).toMatchObject({
      aggregateType: "team",
      aggregateId: linkTeam.teamId,
      eventType: TEAM_MEMBER_JOINED_EVENT_TYPE,
      payload: {
        teamId: linkTeam.teamId,
        userId: linkJoiner.id,
        leaderUserId: linkLeader.id,
        joinedAt: NOW.toISOString(),
      },
    });
    expect(linkMember.joinedAt.toISOString()).toBe(NOW.toISOString());
  });

  it("đồng bộ TeamMember.joinedAt, API-22 và Outbox payload.joinedAt theo đúng thời điểm sau khi nhận đủ khóa team -> user trên cả API-24 và API-25", async () => {
    const uni1 = await factories.university();
    const uni2 = await factories.university();
    const comp = await createCompetition({ minTeamSize: 2, maxTeamSize: 4, minUniversities: 2 });

    const leader = await createVerifiedStudent(uni1.id);
    const codeJoiner = await createVerifiedStudent(uni2.id);
    const linkJoiner = await createVerifiedStudent(uni2.id);
    let currentTime = new Date(NOW.getTime());
    const routes = buildRoutes({ now: () => currentTime });

    const createdTeam = (await (
      await routes.postTeam(
        new Request(`${WEB_ORIGIN}/api/v1/teams`, {
          method: "POST",
          headers: (await loginAs(leader, currentTime)).headers,
          body: JSON.stringify({ competitionId: comp.id, name: "Đội Đồng Bộ JoinedAt" }),
        }),
      )
    ).json()) as { teamId: string; inviteCode: string; inviteLink: string };
    const rawToken = new URL(createdTeam.inviteLink).searchParams.get("token") ?? "";

    // 1. API-24: giữ khóa tài khoản, đợi request vượt qua lockTeamForUpdate và chờ lockUserIdentityForUpdate,
    // sau đó tăng đồng hồ rồi mới nhả khóa -> TeamMember.joinedAt, Outbox payload.joinedAt và API-22 đều khớp thời điểm sau khi lấy khóa.
    const codeJoinerAuth = await loginAs(codeJoiner, currentTime);
    const codeIp = "203.0.113.98";
    trackRateLimit(codeJoiner.id, codeIp);
    const codePostLockTime = new Date(NOW.getTime() + 45_000);

    const { pendingJoin: pendingCodeJoin } = await withHeldAdvisoryLock(
      (tx) => lockUserIdentityForUpdate(tx, codeJoiner.id),
      async () => {
        const pendingJoin = routes.joinByCode(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join`, {
            method: "POST",
            headers: { ...codeJoinerAuth.headers, "x-forwarded-for": codeIp },
            body: JSON.stringify({ inviteCode: createdTeam.inviteCode }),
          }),
        );
        await waitForAdvisoryLockWaiters(userAdvisoryLockKey(codeJoiner.id), 1);
        currentTime = codePostLockTime;
        return { pendingJoin };
      },
    );

    const codeJoinRes = await pendingCodeJoin;
    expect(codeJoinRes.status).toBe(200);

    const codeMember = await db.prisma.teamMember.findFirstOrThrow({
      where: { teamId: createdTeam.teamId, userId: codeJoiner.id, leftAt: null },
    });
    const codeOutbox = await db.prisma.outboxEvent.findUniqueOrThrow({
      where: {
        idempotencyKey: buildTeamMemberJoinedIdempotencyKey(
          createdTeam.teamId,
          codeJoiner.id,
          codeMember.id,
        ),
      },
    });
    const codePayloadJoinedAt = (codeOutbox.payload as { joinedAt: string }).joinedAt;
    expect(codePayloadJoinedAt).toBe(codePostLockTime.toISOString());
    expect(codeMember.joinedAt.toISOString()).toBe(codePayloadJoinedAt);
    expect(codeMember.joinedAt.toISOString()).not.toBe(NOW.toISOString());

    const spaceAfterCodeRes = await routes.getTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${createdTeam.teamId}`, {
        method: "GET",
        headers: { cookie: codeJoinerAuth.cookie },
      }),
      { params: Promise.resolve({ teamId: createdTeam.teamId }) },
    );
    expect(spaceAfterCodeRes.status).toBe(200);
    const spaceAfterCode = (await spaceAfterCodeRes.json()) as {
      members: { userId: string; joinedAt: string }[];
    };
    expect(spaceAfterCode.members.find((m) => m.userId === codeJoiner.id)?.joinedAt).toBe(
      codePostLockTime.toISOString(),
    );

    // 2. API-25: lặp lại kịch bản chờ khóa tài khoản trên đường dẫn mời, tăng đồng hồ sang mốc mới -> TeamMember.joinedAt, Outbox và API-22 khớp tuyệt đối.
    currentTime = new Date(NOW.getTime());
    const linkJoinerAuth = await loginAs(linkJoiner, currentTime);
    const linkPostLockTime = new Date(NOW.getTime() + 90_000);

    const { pendingJoin: pendingLinkJoin } = await withHeldAdvisoryLock(
      (tx) => lockUserIdentityForUpdate(tx, linkJoiner.id),
      async () => {
        const pendingJoin = routes.joinByLink(
          new Request(`${WEB_ORIGIN}/api/v1/teams/join-link`, {
            method: "POST",
            headers: linkJoinerAuth.headers,
            body: JSON.stringify({ token: rawToken }),
          }),
        );
        await waitForAdvisoryLockWaiters(userAdvisoryLockKey(linkJoiner.id), 1);
        currentTime = linkPostLockTime;
        return { pendingJoin };
      },
    );

    const linkJoinRes = await pendingLinkJoin;
    expect(linkJoinRes.status).toBe(200);

    const linkMember = await db.prisma.teamMember.findFirstOrThrow({
      where: { teamId: createdTeam.teamId, userId: linkJoiner.id, leftAt: null },
    });
    const linkOutbox = await db.prisma.outboxEvent.findUniqueOrThrow({
      where: {
        idempotencyKey: buildTeamMemberJoinedIdempotencyKey(
          createdTeam.teamId,
          linkJoiner.id,
          linkMember.id,
        ),
      },
    });
    const linkPayloadJoinedAt = (linkOutbox.payload as { joinedAt: string }).joinedAt;
    expect(linkPayloadJoinedAt).toBe(linkPostLockTime.toISOString());
    expect(linkMember.joinedAt.toISOString()).toBe(linkPayloadJoinedAt);
    expect(linkMember.joinedAt.toISOString()).not.toBe(NOW.toISOString());

    const spaceAfterLinkRes = await routes.getTeam(
      new Request(`${WEB_ORIGIN}/api/v1/teams/${createdTeam.teamId}`, {
        method: "GET",
        headers: { cookie: linkJoinerAuth.cookie },
      }),
      { params: Promise.resolve({ teamId: createdTeam.teamId }) },
    );
    expect(spaceAfterLinkRes.status).toBe(200);
    const spaceAfterLink = (await spaceAfterLinkRes.json()) as {
      members: { userId: string; joinedAt: string }[];
    };
    expect(spaceAfterLink.members.find((m) => m.userId === linkJoiner.id)?.joinedAt).toBe(
      linkPostLockTime.toISOString(),
    );
  });
});
