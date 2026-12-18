// T-112: ma trận IDOR của nhóm bài nộp. Người ngoài đội và thành viên đã rời đội (left_at) phải nhận 404
// ở cả 7 endpoint và không để lại phiên bản hay khóa trường nào. Dùng schema cô lập `it_t112`.
import { randomUUID } from "node:crypto";

import { readRedisUrl, submissionFieldLockKey, submissionFieldLocksIndexKey } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import Redis from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import {
  acquireSubmissionFieldLockEndpoint,
  initRoundSubmissionEndpoint,
  listSubmissionVersionsEndpoint,
  openRoundSubmissionEndpoint,
  releaseSubmissionFieldLockEndpoint,
  restoreSubmissionVersionEndpoint,
  saveSubmissionDraftEndpoint,
} from "./endpoints";
import { createRedisSubmissionFieldLockStore } from "./field-locks";
import {
  createAcquireSubmissionFieldLockHandler,
  createInitRoundSubmissionHandler,
  createListSubmissionVersionsHandler,
  createOpenRoundSubmissionHandler,
  createReleaseSubmissionFieldLockHandler,
  createRestoreSubmissionVersionHandler,
  createSaveSubmissionDraftHandler,
  type SubmissionDeps,
} from "./handlers";

const NOW = new Date("2027-01-05T10:00:00.000Z");
const ORIGIN = "http://localhost:3000";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;
let submissionId = "";

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t112");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
}, 120_000);

afterAll(async () => {
  if (submissionId !== "") {
    await redis?.del(
      submissionFieldLocksIndexKey(submissionId),
      submissionFieldLockKey(submissionId, "problem"),
    );
  }
  await redis?.quit();
  await db?.drop();
});

function buildRoutes() {
  const store = createRedisSubmissionFieldLockStore(redis, {});
  const deps: SubmissionDeps = {
    prisma: () => db.prisma,
    now: () => NOW,
    fieldLockStore: () => store,
  };
  return {
    open: apiRoute(openRoundSubmissionEndpoint, createOpenRoundSubmissionHandler(deps)),
    init: apiRoute(initRoundSubmissionEndpoint, createInitRoundSubmissionHandler(deps)),
    save: apiRoute(saveSubmissionDraftEndpoint, createSaveSubmissionDraftHandler(deps)),
    lock: apiRoute(
      acquireSubmissionFieldLockEndpoint,
      createAcquireSubmissionFieldLockHandler(deps),
    ),
    unlock: apiRoute(
      releaseSubmissionFieldLockEndpoint,
      createReleaseSubmissionFieldLockHandler(deps),
    ),
    versions: apiRoute(listSubmissionVersionsEndpoint, createListSubmissionVersionsHandler(deps)),
    restore: apiRoute(
      restoreSubmissionVersionEndpoint,
      createRestoreSubmissionVersionHandler(deps),
    ),
  };
}

async function login(user: { id: string; systemRole: string }) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t112",
    now: NOW,
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
}

async function fixture() {
  const uni = await factories.university();
  const student = (name: string) =>
    factories.user({
      systemRole: "STUDENT",
      fullName: name,
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    });
  const [leader, former, outsider, organizer] = await Promise.all([
    student("Trưởng nhóm"),
    student("Thành viên đã rời"),
    student("Người ngoài"),
    factories.user({
      systemRole: "STAFF",
      universityId: uni.id,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: NOW,
    }),
  ]);
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: uni.id,
      name: "Đơn vị T112",
      unitType: "CLUB",
      contactUserId: organizer.id,
      status: "APPROVED",
      contactName: "BTC",
      contactEmail: "btc-t112@udn.vn",
    },
  });
  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `comp-t112-${randomUUID().slice(0, 8)}`,
      title: "Cuộc thi T112",
      template: "HACKATHON_48H",
      status: "PUBLISHED",
      registrationDeadline: new Date("2027-01-08T00:00:00.000Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 1,
      createdById: organizer.id,
    },
  });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      status: "OPEN",
      opensAt: new Date("2027-01-01T00:00:00.000Z"),
      submissionDeadline: new Date("2027-01-10T12:00:00.000Z"),
    },
  });
  const team = await db.prisma.team.create({
    data: {
      competitionId: competition.id,
      name: "Đội T112",
      status: "RECRUITING",
      source: "DIRECT",
    },
  });
  await db.prisma.teamMember.createMany({
    data: [
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: leader.id,
        universityId: uni.id,
        role: "LEADER",
      },
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: former.id,
        universityId: uni.id,
        role: "MEMBER",
        leftAt: NOW,
      },
    ],
  });
  return { team, round, leader, former, outsider };
}

describe("T-112: người ngoài đội và thành viên đã rời nhận 404 ở mọi endpoint bài nộp", () => {
  it.each(["outsider", "former"] as const)(
    "%s",
    async (who) => {
      const routes = buildRoutes();
      const f = await fixture();
      const owner = await login(f.leader);
      const created = await routes.init(
        new Request(`${ORIGIN}/api/v1/teams/${f.team.id}/rounds/${f.round.id}/submission`, {
          method: "POST",
          headers: owner,
        }),
        { params: Promise.resolve({ teamId: f.team.id, roundId: f.round.id }) },
      );
      expect(created.status).toBe(201);
      submissionId = ((await created.json()) as { submissionId: string }).submissionId;
      const saved = await routes.save(
        new Request(`${ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
          method: "PATCH",
          headers: owner,
          body: JSON.stringify({ baseVersion: 0, fields: { problem: "nội bộ" } }),
        }),
        { params: Promise.resolve({ submissionId }) },
      );
      expect(saved.status).toBe(200);
      const before = await db.prisma.submissionVersion.count({ where: { submissionId } });

      const headers = await login(f[who]);
      const submissionParams = { params: Promise.resolve({ submissionId }) };
      const teamParams = { params: Promise.resolve({ teamId: f.team.id, roundId: f.round.id }) };
      const url = (path: string) => `${ORIGIN}/api/v1${path}`;
      const responses = await Promise.all([
        routes.open(
          new Request(url(`/teams/${f.team.id}/rounds/${f.round.id}/submission`), { headers }),
          teamParams,
        ),
        routes.init(
          new Request(url(`/teams/${f.team.id}/rounds/${f.round.id}/submission`), {
            method: "POST",
            headers,
          }),
          teamParams,
        ),
        routes.save(
          new Request(url(`/submissions/${submissionId}/draft`), {
            method: "PATCH",
            headers,
            body: JSON.stringify({ baseVersion: 1, fields: { problem: "ghi đè" } }),
          }),
          submissionParams,
        ),
        routes.lock(
          new Request(url(`/submissions/${submissionId}/field-locks`), {
            method: "POST",
            headers,
            body: JSON.stringify({ fieldKey: "problem" }),
          }),
          submissionParams,
        ),
        routes.unlock(
          new Request(url(`/submissions/${submissionId}/field-locks/problem`), {
            method: "DELETE",
            headers,
          }),
          { params: Promise.resolve({ submissionId, fieldKey: "problem" }) },
        ),
        routes.versions(
          new Request(url(`/submissions/${submissionId}/versions`), { headers }),
          submissionParams,
        ),
        routes.restore(
          new Request(url(`/submissions/${submissionId}/versions/1/restore`), {
            method: "POST",
            headers,
          }),
          { params: Promise.resolve({ submissionId, version: "1" }) },
        ),
      ]);

      expect(responses.map((response) => response.status)).toEqual(Array(7).fill(404));
      expect(await db.prisma.submissionVersion.count({ where: { submissionId } })).toBe(before);
      expect(await redis.exists(submissionFieldLockKey(submissionId, "problem"))).toBe(0);
    },
    60_000,
  );
});
