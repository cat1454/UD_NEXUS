import { afterAll, beforeAll, beforeEach, it, expect } from "vitest";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { officialSessions } from "@ud-nexus/db";
import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken } from "@/lib/auth/session";
import {
  createRegistrationEndpoint,
  getMyRegistrationEndpoint,
  listDropSessionsEndpoint,
} from "./endpoints";
import {
  createCreateRegistrationHandler,
  createGetMyRegistrationHandler,
  createListDropSessionsHandler,
} from "./handlers";
import { trialRoute } from "./trial";
let db: TestDatabase, id: string, token: string, staff: string, other: string, studentToken: string;
const now = new Date("2026-12-16T08:00:00Z");
beforeAll(async () => {
  db = await createTestDatabase("it_t069");
  const p = db.prisma;
  const uni = await p.university.create({ data: { code: "VKU", name: "VKU" } });
  async function login(systemRole: "ADMIN" | "STAFF", key: string) {
    const user = await p.user.create({
      data: {
        email: key + "@example.org",
        fullName: key,
        systemRole,
        authProvider: "GOOGLE",
        providerSubject: key,
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: uni.id,
      },
    });
    return {
      userId: user.id,
      ...(await createSession(p, { userId: user.id, systemRole, userAgent: "test", now })),
    };
  }
  token = (await login("ADMIN", "a")).token;
  const lead = await login("STAFF", "b");
  staff = lead.token;
  other = (await login("STAFF", "c")).token;
  const student = await p.user.create({
    data: {
      email: "student-trial@example.org",
      fullName: "Student Trial",
      systemRole: "STUDENT",
      authProvider: "GOOGLE",
      providerSubject: "student-trial",
      verificationStatus: "DOMAIN_VERIFIED",
      universityId: uni.id,
    },
  });
  await p.consentRecord.create({
    data: {
      userId: student.id,
      purpose: "CHAT_HISTORY",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  studentToken = (
    await createSession(p, { userId: student.id, systemRole: "STUDENT", userAgent: "test", now })
  ).token;
  const unit = await p.organizerUnit.create({
    data: {
      universityId: uni.id,
      name: "club",
      unitType: "CLUB",
      contactUserId: lead.userId,
      contactName: "test",
      contactEmail: "b@example.org",
    },
  });
  await p.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: lead.userId, role: "COLLABORATOR" },
  });
  id = (
    await p.competition.create({
      data: {
        organizerUnitId: unit.id,
        slug: "trial",
        title: "Trial",
        template: "HACKATHON_48H",
        registrationDeadline: now,
        minTeamSize: 2,
        maxTeamSize: 4,
        createdById: lead.userId,
        dropPrompt: "default",
        status: "PUBLISHED",
        organizers: { create: { userId: lead.userId, role: "COLLABORATOR" } },
      },
    })
  ).id;
}, 120000);
afterAll(async () => {
  await db?.drop();
});
function post(t: string, delay = 600, competitionId = id, prompt?: string) {
  return trialRoute(
    () => db.prisma,
    () => now,
  )(
    new Request("http://localhost/api", {
      method: "POST",
      headers: {
        cookie: "ud_session=" + t,
        "X-CSRF-Token": deriveCsrfToken(t),
        "content-type": "application/json",
      },
      body: JSON.stringify({ isTrial: true, startsInSeconds: delay, prompt }),
    }),
    { params: Promise.resolve({ competitionId }) },
  );
}
beforeEach(async () => {
  await db.prisma.dropSession.deleteMany({ where: { competitionId: id } });
  await db.prisma.competition.update({
    where: { id },
    data: { status: "PUBLISHED", dropPrompt: "default" },
  });
});
it("allows scoped organizers and admins to try and join a draft competition trial while hiding official draft sessions", async () => {
  await db.prisma.competition.update({ where: { id }, data: { status: "DRAFT" } });
  const officialDraft = await db.prisma.dropSession.create({
    data: {
      competitionId: id,
      promptSnapshot: "official draft prompt",
      isTrial: false,
      status: "SCHEDULED",
      startsAt: new Date(now.getTime() + 3_600_000),
    },
  });

  const createdRes = await post(
    staff,
    0,
    id,
    "Làm sao giảm ùn tắc giao thông quanh các trường ở Đà Nẵng?",
  );
  expect(createdRes.status).toBe(201);
  const { sessionId: trialSessionId } = (await createdRes.json()) as { sessionId: string };
  expect((await post(token, 0)).status).toBe(409);
  expect(await db.prisma.dropSession.count({ where: { competitionId: id } })).toBe(2);

  const deps = { prisma: () => db.prisma, now: () => now };
  const listGet = apiRoute(listDropSessionsEndpoint, createListDropSessionsHandler(deps));
  const listRes = await listGet(
    new Request(`http://localhost/api/v1/drop-sessions?competitionId=${id}`, {
      headers: { cookie: "ud_session=" + studentToken },
    }),
    { params: Promise.resolve({}) },
  );
  expect(listRes.status).toBe(200);
  expect(await listRes.json()).toEqual([]);

  const registerPost = apiRoute(createRegistrationEndpoint, createCreateRegistrationHandler(deps));
  const studentHeaders = {
    cookie: "ud_session=" + studentToken,
    "X-CSRF-Token": deriveCsrfToken(studentToken),
    "content-type": "application/json",
  };
  const statementBody = {
    kind: "INDIVIDUAL",
    statement:
      "Giải pháp đề xuất điều phối xe buýt sinh viên theo khung giờ cao điểm quanh các trường đại học tại Đà Nẵng để giảm ùn tắc hiệu quả.",
    strengthAxis: "TECH_DATA",
    confirm: true,
  };

  const officialRegRes = await registerPost(
    new Request(`http://localhost/api/v1/drop-sessions/${officialDraft.id}/registrations`, {
      method: "POST",
      headers: studentHeaders,
      body: JSON.stringify(statementBody),
    }),
    { params: Promise.resolve({ sessionId: officialDraft.id }) },
  );
  expect(officialRegRes.status).toBe(404);

  const trialRegRes = await registerPost(
    new Request(`http://localhost/api/v1/drop-sessions/${trialSessionId}/registrations`, {
      method: "POST",
      headers: studentHeaders,
      body: JSON.stringify(statementBody),
    }),
    { params: Promise.resolve({ sessionId: trialSessionId }) },
  );
  expect(trialRegRes.status).toBe(201);

  const getMine = apiRoute(getMyRegistrationEndpoint, createGetMyRegistrationHandler(deps));
  const mineRes = await getMine(
    new Request(`http://localhost/api/v1/drop-sessions/${trialSessionId}/registrations/me`, {
      headers: { cookie: "ud_session=" + studentToken },
    }),
    { params: Promise.resolve({ sessionId: trialSessionId }) },
  );
  expect(mineRes.status).toBe(200);
});
it.each([
  [-1, 409],
  [0, 201],
  [1000, 201],
] as const)("checks a matched trial %i ms relative to choiceEndsAt", async (offset, expected) => {
  const choiceEndsAt = new Date(now.getTime() - offset);
  const discussionEndsAt = new Date(choiceEndsAt.getTime() - 90_000);
  const matchedAt = new Date(discussionEndsAt.getTime() - 480_000);
  await db.prisma.dropSession.create({
    data: {
      competitionId: id,
      promptSnapshot: "previous",
      isTrial: true,
      status: "DISCUSSING",
      startsAt: new Date(matchedAt.getTime() - 150_000),
      matchedAt,
      rooms: {
        create: { kind: "ONE_ON_ONE", createdAt: matchedAt, discussionEndsAt, choiceEndsAt },
      },
    },
  });
  expect((await post(staff, 0)).status).toBe(expected);
});
it("checks session, scope and competition", async () => {
  expect((await post("")).status).toBe(401);
  expect((await post(other)).status).toBe(403);
  expect((await post(token, 0, crypto.randomUUID())).status).toBe(404);
});
it("serializes competing requests and excludes trials from stats", async () => {
  const responses = await Promise.all([post(token), post(staff)]);
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(await responses.find((r) => r.ok)?.json()).toMatchObject({
    isTrial: true,
    status: "COLLECTING",
    startsAt: "2026-12-16T08:10:00.000Z",
  });
  expect(await db.prisma.dropSession.count({ where: officialSessions(id) })).toBe(0);
  await db.prisma.dropSession.updateMany({ data: { status: "POSTPONED" } });
  expect((await post(staff, 0)).status).toBe(201);
  await db.prisma.dropSession.create({
    data: {
      competitionId: id,
      promptSnapshot: "official",
      startsAt: new Date(now.getTime() + 1000),
    },
  });
  expect(await db.prisma.dropSession.count({ where: officialSessions(id) })).toBe(1);
  await db.prisma.dropSession.updateMany({ where: { isTrial: true }, data: { status: "CLOSED" } });
  expect((await post(token, 1)).status).toBe(409);
  await db.prisma.competition.update({ where: { id }, data: { dropPrompt: null } });
  expect((await post(token, 2)).status).toBe(400);
  expect((await post(token, 2, id, "  custom  ")).status).toBe(201);
  expect(await db.prisma.dropSession.findFirst({ where: { status: "COLLECTING" } })).toMatchObject({
    promptSnapshot: "custom",
  });
});
