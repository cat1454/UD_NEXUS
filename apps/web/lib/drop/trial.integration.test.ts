import { afterAll, beforeAll, beforeEach, it, expect } from "vitest";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { officialSessions } from "@ud-nexus/db";
import { createSession, deriveCsrfToken } from "@/lib/auth/session";
import { trialRoute } from "./trial";
let db: TestDatabase, id: string, token: string, staff: string, other: string;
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
it("allows scoped organizers and admins to try a draft competition", async () => {
  await db.prisma.competition.update({ where: { id }, data: { status: "DRAFT" } });
  expect((await post(staff, 0)).status).toBe(201);
  expect((await post(token, 0)).status).toBe(409);
  expect(await db.prisma.dropSession.count({ where: { competitionId: id } })).toBe(1);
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
