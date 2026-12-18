import { createHash, randomBytes } from "node:crypto";
import { CONSENT_POLICY_VERSION, notifyPayloadSchema } from "@ud-nexus/core";
import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken, SESSION_COOKIE } from "@/lib/auth/session";
import { requirePrincipal, requireSession } from "@/lib/auth/guard";
import { createAcceptOrganizerInvitationHandler } from "@/lib/invitations/accept";
import { acceptOrganizerInvitationEndpoint } from "@/lib/invitations/endpoints";
import { invitationApiRoute } from "@/lib/invitations/privacy";

import { lockJudgingCompetition } from "./competition-lock";
import { putJudgeConflictsEndpoint } from "./conflicts-endpoints";
import { createPutJudgeConflictsHandler } from "./conflicts-handlers";
import { listCompetitionJudgesEndpoint } from "./judges-endpoints";
import { createListCompetitionJudgesHandler } from "./judges-handlers";
import { revokeJudgeInvitationEndpoint } from "./revoke-endpoint";
import { createRevokeJudgeInvitationHandler } from "./revoke-handler";

const NOW = new Date("2026-12-17T00:00:00.000Z");
let db: TestDatabase;
let prisma: PrismaClient;

beforeAll(async () => {
  db = await createTestDatabase("it_t061_writes");
  prisma = db.prisma;
}, 120_000);
afterAll(async () => db?.drop());

const put = apiRoute(
  putJudgeConflictsEndpoint,
  createPutJudgeConflictsHandler({
    prisma: () => prisma,
    now: () => NOW,
    principal: async (client, request, now) =>
      (await requirePrincipal(client, request, now)).principal,
  }),
);
const list = apiRoute(
  listCompetitionJudgesEndpoint,
  createListCompetitionJudgesHandler({
    prisma: () => prisma,
    now: () => NOW,
    principal: async (client, request, now) =>
      (await requirePrincipal(client, request, now)).principal,
  }),
);
const revoke = apiRoute(
  revokeJudgeInvitationEndpoint,
  createRevokeJudgeInvitationHandler({
    prisma: () => prisma,
    now: () => NOW,
    session: requireSession,
  }),
);

async function fixture(status: "PENDING" | "ACCEPTED" = "ACCEPTED") {
  const factories = createTestFactories(prisma);
  const actor = await factories.user();
  const judge = await factories.user();
  const unit = await factories.organizerUnit({ contactUserId: actor.id });
  await prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: actor.id, role: "LEAD" },
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: actor.id,
  });
  const rawToken = randomBytes(32).toString("base64url");
  const invitation = await prisma.invitation.create({
    data: {
      kind: "JUDGE",
      competitionId: competition.id,
      email: judge.email,
      tokenHash: createHash("sha256").update(rawToken).digest("hex"),
      createdAt: NOW,
      status,
      invitedById: actor.id,
      acceptedById: status === "ACCEPTED" ? judge.id : null,
      acceptedAt: status === "ACCEPTED" ? NOW : null,
      expiresAt: new Date(NOW.getTime() + 604800000),
    },
  });
  const actorSession = await createSession(prisma, {
    userId: actor.id,
    systemRole: actor.systemRole,
    now: NOW,
    userAgent: "vitest",
  });
  const judgeSession = await createSession(prisma, {
    userId: judge.id,
    systemRole: judge.systemRole,
    now: NOW,
    userAgent: "vitest",
  });
  await factories.consentRecord({
    userId: judge.id,
    policyVersion: CONSENT_POLICY_VERSION,
    grantedAt: NOW,
  });
  const team = await prisma.team.create({
    data: { competitionId: competition.id, name: "Team COI", source: "DIRECT" },
  });
  const round = await prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Round 1",
      opensAt: NOW,
      submissionDeadline: new Date(NOW.getTime() + 86400000),
    },
  });
  const submission = await prisma.submission.create({
    data: { teamId: team.id, roundId: round.id },
  });
  const assignment = (client: Pick<PrismaClient, "judgeAssignment"> = prisma) =>
    client.judgeAssignment.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        submissionId: submission.id,
        judgeId: judge.id,
        assignedById: actor.id,
      },
    });
  const send = (method: string, token: string, body: unknown) =>
    new Request("http://localhost:3000/api/v1/test", {
      method,
      headers: {
        cookie: `${SESSION_COOKIE}=${token}`,
        "x-csrf-token": deriveCsrfToken(token),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  return {
    actor,
    judge,
    team,
    competition,
    invitation,
    assignment,
    list: () =>
      list(
        new Request("http://localhost:3000/api/v1/test", {
          headers: { cookie: `${SESSION_COOKIE}=${actorSession.token}` },
        }),
        { params: Promise.resolve({ competitionId: competition.id }) },
      ),
    accept: () =>
      invitationApiRoute(
        acceptOrganizerInvitationEndpoint,
        createAcceptOrganizerInvitationHandler({
          prisma: () => prisma,
          now: () => NOW,
          session: requireSession,
        }),
      )(
        new Request(`http://localhost/api/v1/invitations/${rawToken}/accept`, {
          method: "POST",
          headers: {
            cookie: `${SESSION_COOKIE}=${judgeSession.token}`,
            "x-csrf-token": deriveCsrfToken(judgeSession.token),
          },
        }),
        { params: Promise.resolve({ token: rawToken }) },
      ),
    put: (conflicts: unknown[]) =>
      put(send("PUT", judgeSession.token, { conflicts }), {
        params: Promise.resolve({ competitionId: competition.id }),
      }),
    revoke: () =>
      revoke(send("POST", actorSession.token, { reason: "Thay đổi hội đồng" }), {
        params: Promise.resolve({ competitionId: competition.id, invitationId: invitation.id }),
      }),
  };
}

it("API-109 records the empty declaration and removes only the judge's own conflicts", async () => {
  const f = await fixture();
  await prisma.judgeConflict.create({
    data: {
      competitionId: f.competition.id,
      judgeId: f.judge.id,
      teamId: f.team.id,
      kind: "OTHER",
      reason: "COI",
    },
  });
  expect(await (await f.list()).json()).toMatchObject([{ coiDeclared: false }]);
  expect((await f.put([])).status).toBe(200);
  expect(await (await f.list()).json()).toMatchObject([{ coiDeclared: true, conflictTeamIds: [] }]);
  expect(await prisma.judgeConflict.count({ where: { judgeId: f.judge.id } })).toBe(0);
  expect(
    await prisma.invitation.findUniqueOrThrow({ where: { id: f.invitation.id } }),
  ).toMatchObject({ coiDeclaredAt: NOW });
});

it("API-109 removes an active conflicting assignment and enqueues BTC notification", async () => {
  const f = await fixture();
  const assignment = await f.assignment();
  expect((await f.put([{ teamId: f.team.id, kind: "SUPERVISOR", reason: "COI" }])).status).toBe(
    200,
  );
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: assignment.id } }),
  ).toMatchObject({ status: "REPLACED" });
  expect(
    await prisma.outboxEvent.findFirst({
      where: { aggregateId: f.invitation.id, eventType: "NOTIFY" },
    }),
  ).not.toBeNull();
});

it("API-168 revokes PENDING and rejects a second revoke", async () => {
  const f = await fixture("PENDING");
  expect((await f.revoke()).status).toBe(200);
  expect((await f.revoke()).status).toBe(409);
});

it("API-168 blocks active assignments and otherwise revokes the live grant with audit", async () => {
  const f = await fixture();
  const assignment = await f.assignment();
  expect((await f.revoke()).status).toBe(409);
  await prisma.judgeAssignment.update({
    where: { id: assignment.id },
    data: { status: "LOCKED" },
  });
  const score = await prisma.score.create({
    data: {
      assignmentId: assignment.id,
      submissionId: assignment.submissionId,
      status: "LOCKED",
      average: 8,
      lockedAt: NOW,
    },
  });
  const conflict = await prisma.judgeConflict.create({
    data: {
      competitionId: f.competition.id,
      judgeId: f.judge.id,
      teamId: f.team.id,
      kind: "OTHER",
      reason: "COI",
    },
  });
  expect((await f.revoke()).status).toBe(200);
  expect(await prisma.score.findUniqueOrThrow({ where: { id: score.id } })).toEqual(score);
  expect(await prisma.judgeConflict.findUniqueOrThrow({ where: { id: conflict.id } })).toEqual(
    conflict,
  );
  expect((await findAccessGrants(prisma, f.judge.id)).judgeCompetitionIds).not.toContain(
    f.competition.id,
  );
  expect((await f.put([])).status).toBe(404);
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: assignment.id } }),
  ).toMatchObject({ status: "LOCKED" });
  expect(
    await prisma.auditLog.findFirst({
      where: { targetId: f.invitation.id, action: "JUDGE_REMOVED" },
    }),
  ).not.toBeNull();
});

it("removes a conflicting assignment committed under the common judging lock", async () => {
  const f = await fixture();
  let unlock = () => {};
  let locked = () => {};
  const ready = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const release = new Promise<void>((resolve) => {
    unlock = resolve;
  });
  const holder = prisma.$transaction(async (tx) => {
    await lockJudgingCompetition(tx, f.competition.id);
    locked();
    await release;
    return f.assignment(tx);
  });
  await ready;
  const pending = f.put([{ teamId: f.team.id, kind: "OTHER", reason: "COI" }]);
  unlock();
  const assignment = await holder;
  expect((await pending).status).toBe(200);
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: assignment.id } }),
  ).toMatchObject({ status: "REPLACED" });
});

it("API-168 and API-81 serialize accept/revoke without a surviving grant", async () => {
  const f = await fixture("PENDING");
  const [accepted, revoked] = await Promise.all([f.accept(), f.revoke()]);
  expect([200, 409]).toContain(accepted.status);
  expect(revoked.status).toBe(200);
  expect(
    await prisma.invitation.findUniqueOrThrow({ where: { id: f.invitation.id } }),
  ).toMatchObject({ status: "REVOKED" });
  expect((await findAccessGrants(prisma, f.judge.id)).judgeCompetitionIds).not.toContain(
    f.competition.id,
  );
});

it("API-109 deduplicates concurrent and equivalent faculty declarations but not real changes", async () => {
  const f = await fixture();
  const assignment = await f.assignment();
  const faculty = { faculty: "Khoa CNTT", kind: "SAME_FACULTY", reason: "Quan hệ công tác" };
  const count = () =>
    prisma.outboxEvent.count({
      where: { aggregateId: f.invitation.id, eventType: "NOTIFY" },
    });

  const responses = await Promise.all([f.put([faculty]), f.put([faculty])]);
  expect(responses.map((response) => response.status)).toEqual([200, 200]);
  expect(await count()).toBe(1);
  const before = await prisma.judgeConflict.findMany({ where: { judgeId: f.judge.id } });
  expect(
    (await f.put([{ ...faculty, faculty: " Khoa CNTT ", teamId: null }, faculty])).status,
  ).toBe(200);
  expect(await count()).toBe(1);
  expect(await prisma.judgeConflict.findMany({ where: { judgeId: f.judge.id } })).toEqual(before);
  // Faculty alone has no established mapping to teams, so do not infer a match.
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: assignment.id } }),
  ).toMatchObject({
    status: "ASSIGNED",
  });
  const event = await prisma.outboxEvent.findFirstOrThrow({
    where: { aggregateId: f.invitation.id, eventType: "NOTIFY" },
  });
  expect(notifyPayloadSchema.parse(event.payload).body).toContain(f.competition.id);
  expect(notifyPayloadSchema.parse(event.payload).linkPath).toBe(
    `/organizer/competitions/${f.competition.id}/judges`,
  );
  expect(await (await f.list()).json()).toMatchObject([
    {
      coiDeclared: true,
      conflictTeamIds: [],
      conflictFaculties: ["Khoa CNTT"],
      facultyReviews: [{ teamId: f.team.id, status: "PENDING_REVIEW" }],
    },
  ]);
  // A team created after the declaration must also be treated as unknown.
  const newTeam = await prisma.team.create({
    data: { competitionId: f.competition.id, name: "New team", source: "DIRECT" },
  });
  const council = (await (await f.list()).json()) as {
    facultyReviews: { teamId: string; status: string }[];
  }[];
  expect(council[0]?.facultyReviews).toEqual(
    expect.arrayContaining([
      { teamId: f.team.id, status: "PENDING_REVIEW" },
      { teamId: newTeam.id, status: "PENDING_REVIEW" },
    ]),
  );
  expect((await f.put([{ ...faculty, reason: "Lý do mới" }])).status).toBe(200);
  expect(await count()).toBe(2);
  expect((await f.put([faculty])).status).toBe(200);
  expect(await count()).toBe(3);
  expect((await f.put([])).status).toBe(200);
  expect(await count()).toBe(4);
  expect(await (await f.list()).json()).toMatchObject([
    { coiDeclared: true, conflictFaculties: [], facultyReviews: [] },
  ]);
  expect((await f.put([])).status).toBe(200);
  expect(await count()).toBe(4);
});

it("API-109 repeated team declaration notifies if it removes a newly committed assignment", async () => {
  const f = await fixture();
  const conflicts = [{ teamId: f.team.id, kind: "OTHER", reason: "COI" }];
  const count = () =>
    prisma.outboxEvent.count({ where: { aggregateId: f.invitation.id, eventType: "NOTIFY" } });
  expect((await f.put(conflicts)).status).toBe(200);
  expect(await count()).toBe(0);
  const assignment = await f.assignment();
  expect((await f.put(conflicts)).status).toBe(200);
  expect(await count()).toBe(1);
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: assignment.id } }),
  ).toMatchObject({
    status: "REPLACED",
  });
  expect((await f.put(conflicts)).status).toBe(200);
  expect(await count()).toBe(1);
});
