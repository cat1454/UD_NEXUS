import { reviewHandlers } from "@/lib/organizer/review-handlers";
import { readReviewEndpoint, writeReviewEndpoint } from "@/lib/organizer/review-endpoints";
import { createHash, randomBytes } from "node:crypto";
import { CONSENT_POLICY_VERSION, notifyPayloadSchema } from "@ud-nexus/core";
import { findAccessGrants, type Prisma, type PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken, SESSION_COOKIE } from "@/lib/auth/session";
import { requirePrincipal, requireSession } from "@/lib/auth/guard";
import { createAcceptOrganizerInvitationHandler } from "@/lib/invitations/accept";
import { acceptOrganizerInvitationEndpoint } from "@/lib/invitations/endpoints";
import { invitationApiRoute } from "@/lib/invitations/privacy";

import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import { putJudgeConflictsEndpoint } from "./conflicts-endpoints";
import { createPutJudgeConflictsHandler } from "./conflicts-handlers";
import { listCompetitionJudgesEndpoint } from "./judges-endpoints";
import { createListCompetitionJudgesHandler } from "./judges-handlers";
import { revokeJudgeInvitationEndpoint } from "./revoke-endpoint";
import { createRevokeJudgeInvitationHandler } from "./revoke-handler";
import { reviewJudgeFacultyEndpoint } from "./faculty-review-endpoints";
import { createReviewJudgeFacultyHandler } from "./faculty-review-handler";
import {
  createJudgeAssignmentsEndpoint,
  replaceJudgeAssignmentEndpoint,
  unlockJudgeScoreEndpoint,
} from "./assignment-write-endpoints";
import {
  getJudgeAssignmentEndpoint,
  listJudgeAssignmentsEndpoint,
  lockJudgeScoreEndpoint,
  saveJudgeScoreEndpoint,
} from "./score-endpoints";
import {
  createGetJudgeAssignmentHandler,
  createListJudgeAssignmentsHandler,
  createLockJudgeScoreHandler,
  createSaveJudgeScoreHandler,
} from "./score-handlers";
import {
  createJudgeAssignmentsHandler,
  createReplaceJudgeAssignmentHandler,
  createUnlockJudgeScoreHandler,
} from "./assignment-write-handlers";

const NOW = new Date("2026-12-17T00:00:00.000Z");
let db: TestDatabase;
let prisma: PrismaClient;

beforeAll(async () => {
  db = await createTestDatabase("it_t062_judging");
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
const facultyReview = apiRoute(
  reviewJudgeFacultyEndpoint,
  createReviewJudgeFacultyHandler({
    prisma: () => prisma,
    now: () => NOW,
    session: requireSession,
  }),
);
const assignmentRoute = (now: () => Date) =>
  apiRoute(
    createJudgeAssignmentsEndpoint,
    createJudgeAssignmentsHandler({ prisma: () => prisma, now, session: requireSession }),
  );
const replaceJudge = apiRoute(
  replaceJudgeAssignmentEndpoint,
  createReplaceJudgeAssignmentHandler({
    prisma: () => prisma,
    now: () => NOW,
    session: requireSession,
  }),
);
const unlockScore = apiRoute(
  unlockJudgeScoreEndpoint,
  createUnlockJudgeScoreHandler({ prisma: () => prisma, now: () => NOW, session: requireSession }),
);
const listJudgeAssignments = apiRoute(
  listJudgeAssignmentsEndpoint,
  createListJudgeAssignmentsHandler({
    prisma: () => prisma,
    now: () => NOW,
    principal: requirePrincipal,
    session: requireSession,
  }),
);
const getJudgeAssignment = apiRoute(
  getJudgeAssignmentEndpoint,
  createGetJudgeAssignmentHandler({
    prisma: () => prisma,
    now: () => NOW,
    principal: requirePrincipal,
    session: requireSession,
  }),
);
const saveJudgeScore = apiRoute(
  saveJudgeScoreEndpoint,
  createSaveJudgeScoreHandler({
    prisma: () => prisma,
    now: () => NOW,
    principal: requirePrincipal,
    session: requireSession,
  }),
);
const lockJudgeScore = apiRoute(
  lockJudgeScoreEndpoint,
  createLockJudgeScoreHandler({
    prisma: () => prisma,
    now: () => NOW,
    principal: requirePrincipal,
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
  const university = await factories.university();
  const teamMember = await prisma.teamMember.create({
    data: {
      competitionId: competition.id,
      teamId: team.id,
      userId: actor.id,
      universityId: university.id,
      role: "LEADER",
    },
  });
  const round = await prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Round 1",
      opensAt: NOW,
      submissionDeadline: new Date(NOW.getTime() + 86400000),
      status: "CLOSED",
      judgingDeadline: new Date(NOW.getTime() + 86400000),
    },
  });
  const submission = await prisma.submission.create({
    data: { teamId: team.id, roundId: round.id, status: "SUBMITTED" },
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
    teamMember,
    university,
    competition,
    invitation,
    actorSession,
    judgeSession,
    round,
    submission,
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
    facultyReview: (reviewStatus: "CONFLICT" | "CLEARED", reviewedMemberIds = [teamMember.id]) =>
      facultyReview(
        send("PUT", actorSession.token, {
          status: reviewStatus,
          reason: "Manual đối chiếu theo danh sách đơn vị xác nhận",
          evidence: "Mã đối chiếu test 1",
          reviewedMemberIds,
        }),
        {
          params: Promise.resolve({
            competitionId: competition.id,
            judgeId: judge.id,
            teamId: team.id,
          }),
        },
      ),
    assign: (
      mode: "AUTO" | "MANUAL",
      assignments: { submissionId: string; judgeIds: string[] }[],
      now: () => Date = () => NOW,
    ) =>
      assignmentRoute(now)(send("POST", actorSession.token, { mode, assignments }), {
        params: Promise.resolve({ roundId: round.id }),
      }),
    replace: (assignmentId: string, newJudgeId: string, reason = "Lý do thay giám khảo") =>
      replaceJudge(send("POST", actorSession.token, { newJudgeId, reason }), {
        params: Promise.resolve({ assignmentId }),
      }),
    unlock: (scoreId: string, reason = "Lý do mở khóa") =>
      unlockScore(send("POST", actorSession.token, { reason }), {
        params: Promise.resolve({ scoreId }),
      }),
    revoke: () =>
      revoke(send("POST", actorSession.token, { reason: "Thay đổi hội đồng" }), {
        params: Promise.resolve({ competitionId: competition.id, invitationId: invitation.id }),
      }),
  };
}

async function acceptedJudge(competitionId: string, inviterId: string) {
  const factories = createTestFactories(prisma);
  const judge = await factories.user();
  const rawToken = randomBytes(32).toString("base64url");
  const invitation = await prisma.invitation.create({
    data: {
      kind: "JUDGE",
      competitionId,
      email: judge.email,
      tokenHash: createHash("sha256").update(rawToken).digest("hex"),
      createdAt: NOW,
      status: "ACCEPTED",
      invitedById: inviterId,
      acceptedById: judge.id,
      acceptedAt: NOW,
      coiDeclaredAt: NOW,
      expiresAt: new Date(NOW.getTime() + 604800000),
    },
  });
  return { judge, invitation };
}

it("API-98 AUTO assigns two eligible judges and keeps identical retry idempotent", async () => {
  const f = await fixture();
  await f.put([]);
  const second = await acceptedJudge(f.competition.id, f.actor.id);
  const firstResponse = await f.assign("AUTO", [{ submissionId: f.submission.id, judgeIds: [] }]);
  expect(firstResponse.status).toBe(201);
  expect(
    await prisma.judgeAssignment.count({
      where: {
        submissionId: f.submission.id,
        status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] },
      },
    }),
  ).toBe(2);
  expect((await f.assign("AUTO", [{ submissionId: f.submission.id, judgeIds: [] }])).status).toBe(
    201,
  );
  expect(
    await prisma.judgeAssignment.count({
      where: {
        submissionId: f.submission.id,
        status: { in: ["ASSIGNED", "IN_PROGRESS", "LOCKED"] },
      },
    }),
  ).toBe(2);
  expect(
    await prisma.invitation.findUniqueOrThrow({ where: { id: second.invitation.id } }),
  ).toMatchObject({ status: "ACCEPTED" });
});

it("API-98 MANUAL returns COI_CONFLICT for a declared team conflict", async () => {
  const f = await fixture();
  expect((await f.put([{ teamId: f.team.id, kind: "SUPERVISOR", reason: "COI" }])).status).toBe(
    200,
  );
  const response = await f.assign("MANUAL", [
    { submissionId: f.submission.id, judgeIds: [f.judge.id] },
  ]);
  expect(response.status).toBe(409);
  expect(await response.text()).toContain("COI_CONFLICT");
  expect(await prisma.judgeAssignment.count({ where: { submissionId: f.submission.id } })).toBe(0);
});

/** Đề tài NCKH gắn với đội, đã được `advisorId` đồng ý hướng dẫn vào lúc `approvedAt`. */
async function advisedResearchLink(
  f: Awaited<ReturnType<typeof fixture>>,
  advisorId: string,
  options: { approved?: boolean; approvedAt?: Date } = {},
) {
  const factories = createTestFactories(prisma);
  const { approved = true, approvedAt = new Date(NOW.getTime() - 60_000) } = options;
  const project = await prisma.researchProject.create({
    data: {
      leadId: (await factories.user()).id,
      advisorId,
      title: "Đề tài nguồn",
      summary: "Tóm tắt",
      status: "DRAFT",
    },
  });
  await prisma.researchDecision.create({
    data: {
      projectId: project.id,
      actorId: advisorId,
      stage: "ADVISOR",
      approved,
      reason: approved ? null : "Không nhận hướng dẫn",
      createdAt: approvedAt,
    },
  });
  await prisma.researchCompetitionLink.create({
    data: {
      projectId: project.id,
      teamId: f.team.id,
      competitionId: f.competition.id,
      direction: "TO_COMPETITION",
    },
  });
}

const judgeNotices = async (type: string) =>
  (await prisma.outboxEvent.findMany({ where: { eventType: "NOTIFY" }, orderBy: { id: "asc" } }))
    .map((event) => notifyPayloadSchema.parse(event.payload))
    .filter((payload) => payload.type === type);

it("API-98 không phân công giảng viên hướng dẫn đề tài của đội dù đã khai không xung đột", async () => {
  const f = await fixture();
  await f.put([]);
  const second = await acceptedJudge(f.competition.id, f.actor.id);
  const third = await acceptedJudge(f.competition.id, f.actor.id);
  await advisedResearchLink(f, f.judge.id);
  await advisedResearchLink(f, second.judge.id, { approved: false });

  const manual = await f.assign("MANUAL", [
    { submissionId: f.submission.id, judgeIds: [f.judge.id, third.judge.id] },
  ]);
  expect(manual.status).toBe(409);
  expect(await manual.json()).toMatchObject({ errorCode: "COI_CONFLICT" });

  const auto = await f.assign("AUTO", [{ submissionId: f.submission.id, judgeIds: [] }]);
  expect(auto.status).toBe(201);
  const { data } = (await auto.json()) as { data: { judgeId: string }[] };
  expect(data.map(({ judgeId }) => judgeId).sort()).toEqual(
    [second.judge.id, third.judge.id].sort(),
  );
});

it("API-98 báo mỗi giám khảo một lần kèm hạn chấm và không báo lại khi gửi lặp", async () => {
  const f = await fixture();
  await f.put([]);
  const second = await acceptedJudge(f.competition.id, f.actor.id);
  const body = [{ submissionId: f.submission.id, judgeIds: [f.judge.id, second.judge.id] }];
  const before = (await judgeNotices("JUDGE_ASSIGNED")).length;
  expect((await f.assign("MANUAL", body)).status).toBe(201);
  expect((await f.assign("MANUAL", body)).status).toBe(201);
  const notices = (await judgeNotices("JUDGE_ASSIGNED")).slice(before);
  expect(notices.flatMap(({ recipientIds }) => recipientIds).sort()).toEqual(
    [f.judge.id, second.judge.id].sort(),
  );
  for (const notice of notices) {
    expect(notice).toMatchObject({ eventGroup: "ROLE_EVENTS", linkPath: "/judge/assignments" });
    expect(notice.title).toContain("1 bài");
    // Tên đội không đi ra ngoài qua thư.
    expect(notice.body).not.toContain(f.team.name);
  }
});

it("API-98 rechecks the deadline after waiting for the competition lock", async () => {
  const f = await fixture();
  await f.put([]);
  await acceptedJudge(f.competition.id, f.actor.id);
  let now = NOW;
  const { pending } = await prisma.$transaction(async (tx) => {
    await lockJudgingCompetition(tx, f.competition.id);
    const pending = f.assign("AUTO", [{ submissionId: f.submission.id, judgeIds: [] }], () => now);
    // Wait for this transaction to block the competing request before advancing the clock.
    for (let attempt = 0; attempt < 100; attempt++) {
      const [row] = await tx.$queryRaw<
        { waiting: boolean }[]
      >`SELECT EXISTS(SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS waiting`;
      if (row?.waiting) {
        now = new Date(NOW.getTime() + 86400001);
        return { pending };
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error("Assignment request did not wait for the competition lock");
  });
  expect((await pending).status).toBe(409);
  expect(await prisma.judgeAssignment.count({ where: { submissionId: f.submission.id } })).toBe(0);
});

it("API-98 MANUAL rejects a pending faculty review and rolls back the batch", async () => {
  const f = await fixture();
  await f.put([{ faculty: "Khoa cần rà soát", kind: "SAME_FACULTY", reason: "Khai báo" }]);
  const second = await acceptedJudge(f.competition.id, f.actor.id);
  const response = await f.assign("MANUAL", [
    { submissionId: f.submission.id, judgeIds: [f.judge.id, second.judge.id] },
  ]);
  expect(response.status).toBe(409);
  expect(await prisma.judgeAssignment.count({ where: { submissionId: f.submission.id } })).toBe(0);
});

it("API-98 rejects a submission whose team belongs to a different competition", async () => {
  const f = await fixture();
  await f.put([]);
  const factories = createTestFactories(prisma);
  const foreignCompetition = await factories.competition({
    organizerUnitId: f.competition.organizerUnitId,
    createdById: f.actor.id,
  });
  const foreignTeam = await prisma.team.create({
    data: { competitionId: foreignCompetition.id, name: "Foreign scope team", source: "DIRECT" },
  });
  const mismatchedSubmission = await prisma.submission.create({
    data: { teamId: foreignTeam.id, roundId: f.round.id, status: "SUBMITTED" },
  });
  const response = await f.assign("MANUAL", [
    { submissionId: mismatchedSubmission.id, judgeIds: [f.judge.id] },
  ]);
  expect(response.status).toBe(404);
  expect(
    await prisma.judgeAssignment.count({ where: { submissionId: mismatchedSubmission.id } }),
  ).toBe(0);
});

it("API-99 không thay giám khảo đã khóa điểm", async () => {
  const f = await fixture();
  await f.put([]);
  const old = await f.assignment();
  await prisma.judgeAssignment.update({ where: { id: old.id }, data: { status: "LOCKED" } });
  const third = await acceptedJudge(f.competition.id, f.actor.id);
  const response = await f.replace(old.id, third.judge.id);
  expect(response.status).toBe(409);
  expect(await prisma.judgeAssignment.count({ where: { submissionId: f.submission.id } })).toBe(1);
});

it("API-99 thay được giám khảo báo bận trước hạn và giữ dòng phân công cũ", async () => {
  const f = await fixture();
  await f.put([]);
  const old = await f.assignment();
  await prisma.judgeAssignment.update({
    where: { id: old.id },
    data: { dueAt: new Date(NOW.getTime() + 60_000) },
  });
  const other = await acceptedJudge(f.competition.id, f.actor.id);
  const third = await acceptedJudge(f.competition.id, f.actor.id);
  await prisma.judgeAssignment.create({
    data: {
      competitionId: f.competition.id,
      roundId: f.round.id,
      submissionId: f.submission.id,
      judgeId: other.judge.id,
      assignedById: f.actor.id,
      status: "ASSIGNED",
    },
  });
  const response = await f.replace(old.id, third.judge.id);
  expect(response.status).toBe(200);
  expect(await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({
    status: "REPLACED",
  });
  expect(
    await prisma.judgeAssignment.count({
      where: { submissionId: f.submission.id, judgeId: old.judgeId },
    }),
  ).toBe(1);
  expect((await judgeNotices("JUDGE_ASSIGNED")).at(-1)?.recipientIds).toEqual([third.judge.id]);
  expect((await judgeNotices("JUDGE_ASSIGNMENT_REPLACED")).at(-1)?.recipientIds).toEqual([
    f.judge.id,
  ]);
});

it("API-100 unlocks staged-but-unpublished scores without changing score values", async () => {
  const f = await fixture();
  await f.put([]);
  const assignment = await f.assignment();
  await prisma.judgeAssignment.update({ where: { id: assignment.id }, data: { status: "LOCKED" } });
  const score = await prisma.score.create({
    data: {
      assignmentId: assignment.id,
      submissionId: f.submission.id,
      status: "LOCKED",
      average: 8.5,
      comment: "Giữ nguyên",
      lockedAt: NOW,
    },
  });
  await prisma.competitionResult.create({
    data: {
      competitionId: f.competition.id,
      roundId: f.round.id,
      teamId: f.team.id,
      status: "STAGED",
      outcome: "ADVANCED",
    },
  });
  const response = await f.unlock(score.id);
  expect(response.status).toBe(200);
  expect(await prisma.score.findUniqueOrThrow({ where: { id: score.id } })).toMatchObject({
    status: "UNLOCKED",
    average: score.average,
    comment: "Giữ nguyên",
    unlockReason: "Lý do mở khóa",
  });
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: assignment.id } }),
  ).toMatchObject({ status: "IN_PROGRESS" });
  expect(
    await prisma.outboxEvent.count({
      where: { aggregateType: "SCORE", aggregateId: score.id, eventType: "NOTIFY" },
    }),
  ).toBe(1);
});

async function prepareScoring(
  f: Awaited<ReturnType<typeof fixture>>,
  filesSnapshot: { fileId: string; objectKey: string; sha256: string; originalName: string }[] = [],
) {
  await f.put([]);
  const assignment = await f.assignment();
  const criteria = await Promise.all(
    [1, 2, 3].map((priority) =>
      prisma.rubricCriterion.create({
        data: {
          competitionId: f.competition.id,
          name: `Criterion ${priority}`,
          description: null,
          tieBreakPriority: priority,
          displayOrder: priority,
        },
      }),
    ),
  );
  await prisma.round.update({ where: { id: f.round.id }, data: { status: "JUDGING" } });
  await prisma.submission.update({
    where: { id: f.submission.id },
    data: {
      status: "UNDER_REVIEW",
      submittedVersionNo: 1,
      submittedAt: NOW,
      officialLinkCheck: { version: 1, links: [] },
    },
  });
  await prisma.submissionVersion.create({
    data: {
      submissionId: f.submission.id,
      versionNo: 1,
      source: "OFFICIAL",
      createdById: f.actor.id,
      content: {
        fields: { abstract: "Official submission" },
        linksSnapshot: [],
        filesSnapshot,
      },
    },
  });
  const request = (method: string, token: string, body?: unknown, query = "") =>
    new Request(`http://localhost:3000/api/v1/judge/assignments/test${query}`, {
      method,
      headers: {
        cookie: `${SESSION_COOKIE}=${token}`,
        "x-csrf-token": deriveCsrfToken(token),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const params = { params: Promise.resolve({ assignmentId: assignment.id }) };
  const putScore = (
    items: { criterionId: string; value: number; comment: string | null }[],
    overallComment: string | null = "Review",
  ) => saveJudgeScore(request("PUT", f.judgeSession.token, { items, overallComment }), params);
  const lock = () => lockJudgeScore(request("POST", f.judgeSession.token), params);
  const detail = () => getJudgeAssignment(request("GET", f.judgeSession.token), params);
  const list = (query = "") =>
    listJudgeAssignments(request("GET", f.judgeSession.token, undefined, query), {
      params: Promise.resolve({}),
    });
  return { assignment, criteria, request, params, putScore, lock, detail, list };
}

it("API-110 excludes COI teams before calculating totals and paginating", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  await prisma.judgeAssignment.update({
    where: { id: scoring.assignment.id },
    data: { dueAt: NOW },
  });
  // Keep an active assignment to exercise the read-time COI check, not just REPLACED filtering.
  await prisma.judgeConflict.create({
    data: {
      competitionId: f.competition.id,
      judgeId: f.judge.id,
      teamId: f.team.id,
      kind: "OTHER",
      reason: "COI",
    },
  });
  const eligible = [];
  for (const offset of [1, 2]) {
    const team = await prisma.team.create({
      data: {
        competitionId: f.competition.id,
        name: `Eligible team ${offset}`,
        source: "DIRECT",
      },
    });
    const submission = await prisma.submission.create({
      data: { teamId: team.id, roundId: f.round.id, status: "SUBMITTED" },
    });
    eligible.push(
      await prisma.judgeAssignment.create({
        data: {
          competitionId: f.competition.id,
          roundId: f.round.id,
          submissionId: submission.id,
          judgeId: f.judge.id,
          assignedById: f.actor.id,
          dueAt: new Date(NOW.getTime() + offset),
        },
      }),
    );
  }
  for (const page of [1, 2]) {
    const response = await scoring.list(`?competitionId=${f.competition.id}&page=${page}&size=1`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { meta: unknown; data: unknown[] };
    expect(body.meta).toEqual({ page, size: 1, total: 2, totalPages: 2 });
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ assignmentId: eligible[page - 1]!.id });
  }
  const empty = await scoring.list(`?competitionId=${f.competition.id}&page=3&size=1`);
  expect(empty.status).toBe(200);
  expect(await empty.json()).toEqual({
    data: [],
    meta: { page: 3, size: 1, total: 2, totalPages: 2 },
  });
});

it("API-110, API-111 không chờ khóa cuộc thi và áp dụng khai báo xung đột ngay khi được lưu", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  const readBoth = async () => {
    const [list, detail] = await Promise.all([scoring.list(), scoring.detail()]);
    const { data } = (await list.json()) as { data: { assignmentId: string }[] };
    return { ids: data.map((row) => row.assignmentId), detail };
  };

  await prisma.$transaction(async (tx) => {
    await lockJudgingCompetition(tx, f.competition.id);
    await tx.$queryRaw`SELECT id FROM judge_assignments WHERE id = ${scoring.assignment.id}::uuid FOR UPDATE`;
    await tx.judgeConflict.create({
      data: {
        competitionId: f.competition.id,
        judgeId: f.judge.id,
        teamId: f.team.id,
        kind: "OTHER",
        reason: "COI",
      },
    });
    // Còn chờ khóa thì hai API không trả lời trước hạn này, vì khóa chỉ nhả khi giao dịch kết thúc.
    const whileLocked = await Promise.race([
      readBoth(),
      new Promise<"blocked">((resolve) => setTimeout(() => resolve("blocked"), 3_000)),
    ]);
    if (whileLocked === "blocked") throw new Error("API xem của Giám khảo đang chờ khóa cuộc thi");
    expect(whileLocked.ids).toEqual([scoring.assignment.id]);
    expect(whileLocked.detail.status).toBe(200);
  });

  const afterCommit = await readBoth();
  expect(afterCommit.ids).toEqual([]);
  expect(afterCommit.detail.status).toBe(409);
  expect(await afterCommit.detail.text()).toContain("COI_CONFLICT");
});

it("API-111 exposes only the official manifest while judging and GET leaves state unchanged", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  expect(await (await scoring.list()).json()).toMatchObject({
    data: [{ assignmentId: scoring.assignment.id, assignmentStatus: "ASSIGNED" }],
  });
  const response = await scoring.detail();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    assignmentStatus: "ASSIGNED",
    submission: { submittedVersionNo: 1, fields: { abstract: "Official submission" }, files: [] },
  });
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: scoring.assignment.id } }),
  ).toMatchObject({
    status: "ASSIGNED",
  });
  expect(await prisma.score.count({ where: { assignmentId: scoring.assignment.id } })).toBe(0);
  await prisma.round.update({ where: { id: f.round.id }, data: { status: "OPEN" } });
  expect((await scoring.detail()).status).toBe(409);
});

it("API-111 returns CLEAN manifest file metadata as JSON without internal keys", async () => {
  const f = await fixture();
  const file = await prisma.submissionFile.create({
    data: {
      submissionId: f.submission.id,
      storageKey: `submissions/${f.submission.id}/official.pdf`,
      originalName: "official.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024n,
      sha256: createHash("sha256").update("official file").digest("hex"),
      scanStatus: "CLEAN",
      uploadedById: f.actor.id,
    },
  });
  const scoring = await prepareScoring(f, [
    {
      fileId: file.id,
      originalName: file.originalName,
      objectKey: file.storageKey,
      sha256: file.sha256,
    },
  ]);
  const response = await scoring.detail();
  expect(response.status).toBe(200);
  const body = (await response.json()) as { submission: { files: { sizeBytes: unknown }[] } };
  // Exact equality also rules out storageKey, objectKey, sha256 and any other internal fields.
  expect(body.submission.files).toEqual([
    {
      fileId: file.id,
      originalName: file.originalName,
      mimeType: file.mimeType,
      sizeBytes: 1024,
      scanStatus: "CLEAN",
    },
  ]);
  expect(typeof body.submission.files[0]?.sizeBytes).toBe("number");
});

it("API-111 permits read-only review after DONE only for a locked assignment and score", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  await prisma.score.create({
    data: {
      assignmentId: scoring.assignment.id,
      submissionId: f.submission.id,
      status: "LOCKED",
      average: 8,
      lockedAt: NOW,
    },
  });
  await prisma.judgeAssignment.update({
    where: { id: scoring.assignment.id },
    data: { status: "LOCKED" },
  });
  await prisma.round.update({
    where: { id: f.round.id },
    data: { status: "DONE", resultsPublishedAt: NOW },
  });
  expect((await scoring.detail()).status).toBe(200);
  await prisma.judgeAssignment.update({
    where: { id: scoring.assignment.id },
    data: { status: "IN_PROGRESS" },
  });
  expect((await scoring.detail()).status).toBe(409);
});

it("API-112 replaces draft items and API-113 atomically locks the score and assignment", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  await prisma.judgeAssignment.update({
    where: { id: scoring.assignment.id },
    data: { dueAt: new Date(NOW.getTime() - 1) },
  });
  const partial = await scoring.putScore([
    { criterionId: scoring.criteria[0]!.id, value: 8, comment: "First" },
  ]);
  expect(partial.status).toBe(200);
  expect(await partial.json()).toMatchObject({ status: "DRAFT", assignmentStatus: "IN_PROGRESS" });
  const replacement = await scoring.putScore([
    { criterionId: scoring.criteria[0]!.id, value: 8, comment: null },
    { criterionId: scoring.criteria[1]!.id, value: 9, comment: null },
    { criterionId: scoring.criteria[2]!.id, value: 9, comment: null },
  ]);
  expect(replacement.status).toBe(200);
  expect(
    await prisma.scoreItem.count({ where: { score: { assignmentId: scoring.assignment.id } } }),
  ).toBe(3);
  const locked = await scoring.lock();
  expect(locked.status).toBe(200);
  expect(await locked.json()).toMatchObject({
    status: "LOCKED",
    assignmentStatus: "LOCKED",
    average: 8.67,
  });
  const persistedScore = await prisma.score.findUniqueOrThrow({
    where: { assignmentId: scoring.assignment.id },
  });
  expect(persistedScore).toMatchObject({ status: "LOCKED", lockedAt: NOW });
  expect(persistedScore.average?.toFixed(2)).toBe("8.67");
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: scoring.assignment.id } }),
  ).toMatchObject({ status: "LOCKED" });
});

it("API-112 accepts tenths, rejects extra precision and locks the exact saved revision", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  const items = scoring.criteria.map(({ id }, i) => ({
    criterionId: id,
    value: [8.5, 8.2, 9.1][i]!,
    comment: null,
  }));
  const saved = await scoring.putScore(items);
  expect(saved.status).toBe(200);
  const { revision } = (await saved.json()) as { revision: string };
  for (const value of [8.55, 0.9, 10.1]) {
    expect((await scoring.putScore([{ ...items[0]!, value }])).status).toBe(400);
  }
  const req = scoring.request("POST", f.judgeSession.token);
  req.headers.set("X-Score-Revision", revision);
  const locked = await lockJudgeScore(req, scoring.params);
  expect(await locked.json()).toMatchObject({ status: "LOCKED", average: 8.6 });
});

async function readScoringState(assignmentId: string) {
  const [assignment, score] = await Promise.all([
    prisma.judgeAssignment.findUniqueOrThrow({ where: { id: assignmentId } }),
    prisma.score.findUniqueOrThrow({
      where: { assignmentId },
      include: { scoreItems: { orderBy: { criterionId: "asc" } } },
    }),
  ]);
  return { assignment, score };
}

it("API-112 rejects PUT after locking with SCORE_LOCKED and leaves all persisted scores unchanged", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  const items = scoring.criteria.map((criterion) => ({
    criterionId: criterion.id,
    value: 8,
    comment: "Original",
  }));
  expect((await scoring.putScore(items)).status).toBe(200);
  expect((await scoring.lock()).status).toBe(200);
  const before = await readScoringState(scoring.assignment.id);

  const response = await scoring.putScore(
    [{ criterionId: items[0]!.criterionId, value: 1, comment: "Changed" }],
    "Changed overall",
  );
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ errorCode: "SCORE_LOCKED" });
  expect(await readScoringState(scoring.assignment.id)).toEqual(before);
});

it("API-112 and API-113 deny an Admin even for their own assignment without changing scores", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  const items = scoring.criteria.map((criterion) => ({
    criterionId: criterion.id,
    value: 8,
    comment: null,
  }));
  expect((await scoring.putScore(items)).status).toBe(200);
  const before = await readScoringState(scoring.assignment.id);
  expect(before.score.status).toBe("DRAFT");

  // An Admin with the original assignment is otherwise eligible: the role check must deny the write.
  await prisma.user.update({ where: { id: f.judge.id }, data: { systemRole: "ADMIN" } });
  const admin = await createSession(prisma, {
    userId: f.judge.id,
    systemRole: "ADMIN",
    now: NOW,
    userAgent: "vitest",
  });
  const save = await saveJudgeScore(
    scoring.request("PUT", admin.token, {
      items: items.map((item) => ({ ...item, value: 1 })),
      overallComment: "Admin edit",
    }),
    scoring.params,
  );
  expect(save.status).toBe(404);
  expect(await save.json()).toMatchObject({ errorCode: "NOT_FOUND" });
  expect(await readScoringState(scoring.assignment.id)).toEqual(before);

  const lock = await lockJudgeScore(scoring.request("POST", admin.token), scoring.params);
  expect(lock.status).toBe(404);
  expect(await lock.json()).toMatchObject({ errorCode: "NOT_FOUND" });
  expect(await readScoringState(scoring.assignment.id)).toEqual(before);
});

it("API-112 keeps an API-100 unlocked score UNLOCKED and clears its old average and timestamp", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  await prisma.score.create({
    data: {
      assignmentId: scoring.assignment.id,
      submissionId: f.submission.id,
      status: "LOCKED",
      average: 8,
      lockedAt: NOW,
      scoreItems: {
        create: scoring.criteria.map((criterion) => ({ criterionId: criterion.id, value: 8 })),
      },
    },
  });
  await prisma.judgeAssignment.update({
    where: { id: scoring.assignment.id },
    data: { status: "LOCKED" },
  });
  expect(
    (
      await f.unlock(
        (await prisma.score.findUniqueOrThrow({ where: { assignmentId: scoring.assignment.id } }))
          .id,
      )
    ).status,
  ).toBe(200);
  const unchanged = await scoring.putScore(
    scoring.criteria.map((criterion) => ({ criterionId: criterion.id, value: 8, comment: null })),
    null,
  );
  expect(await unchanged.json()).toMatchObject({
    status: "UNLOCKED",
    average: 8,
    lockedAt: NOW.toISOString(),
  });
  const response = await scoring.putScore([
    { criterionId: scoring.criteria[0]!.id, value: 7, comment: null },
  ]);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    status: "UNLOCKED",
    average: null,
    lockedAt: null,
  });
  expect(
    await prisma.score.findUniqueOrThrow({ where: { assignmentId: scoring.assignment.id } }),
  ).toMatchObject({
    status: "UNLOCKED",
    average: null,
    lockedAt: null,
  });
});

it("API-113 serializes concurrent lock attempts so only one succeeds", async () => {
  const f = await fixture();
  const scoring = await prepareScoring(f);
  await scoring.putScore(
    scoring.criteria.map((criterion, index) => ({
      criterionId: criterion.id,
      value: 7 + index,
      comment: null,
    })),
  );
  const responses = await Promise.all([scoring.lock(), scoring.lock()]);
  expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  expect(
    await prisma.score.count({ where: { assignmentId: scoring.assignment.id, status: "LOCKED" } }),
  ).toBe(1);
  expect(
    await prisma.judgeAssignment.count({ where: { id: scoring.assignment.id, status: "LOCKED" } }),
  ).toBe(1);
});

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

it("API-170 persists a faculty conflict, replaces active assignments, preserves scores, and deduplicates retry", async () => {
  const f = await fixture();
  await f.put([{ faculty: "Khoa đối chiếu", kind: "SAME_FACULTY", reason: "Khai báo khoa" }]);
  const assignment = await f.assignment();
  const score = await prisma.score.create({
    data: {
      assignmentId: assignment.id,
      submissionId: assignment.submissionId,
      status: "DRAFT",
      average: 7,
    },
  });

  expect((await f.facultyReview("CONFLICT")).status).toBe(200);
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: assignment.id } }),
  ).toMatchObject({ status: "REPLACED" });
  expect(await prisma.score.findUniqueOrThrow({ where: { id: score.id } })).toEqual(score);
  expect(await prisma.judgeFacultyReview.count({ where: { teamId: f.team.id } })).toBe(1);
  expect(
    await prisma.outboxEvent.count({
      where: { aggregateType: "JUDGE_FACULTY_REVIEW", eventType: "NOTIFY" },
    }),
  ).toBe(1);
  expect((await f.facultyReview("CONFLICT")).status).toBe(200);
  expect(await prisma.judgeFacultyReview.count({ where: { teamId: f.team.id } })).toBe(1);
  expect(
    await prisma.outboxEvent.count({
      where: { aggregateType: "JUDGE_FACULTY_REVIEW", eventType: "NOTIFY" },
    }),
  ).toBe(1);
  expect(await (await f.list()).json()).toMatchObject([
    { facultyReviews: [{ teamId: f.team.id, status: "CONFLICT", reviewedMemberCount: 1 }] },
  ]);
});

it("API-170 records the same conflict again when the roster changes", async () => {
  const f = await fixture();
  await f.put([{ faculty: "Faculty X", kind: "SAME_FACULTY", reason: "Faculty declaration" }]);
  expect((await f.facultyReview("CONFLICT")).status).toBe(200);
  const other = await createTestFactories(prisma).user();
  await prisma.teamMember.create({
    data: {
      competitionId: f.competition.id,
      teamId: f.team.id,
      userId: other.id,
      universityId: f.university.id,
      role: "MEMBER",
    },
  });
  expect(await (await f.list()).json()).toMatchObject([
    { facultyReviews: [{ status: "PENDING_REVIEW" }] },
  ]);
  expect((await f.facultyReview("CONFLICT")).status).toBe(200);
  expect(await (await f.list()).json()).toMatchObject([
    { facultyReviews: [{ status: "CONFLICT" }] },
  ]);
  expect((await f.facultyReview("CONFLICT")).status).toBe(200);
  expect(await prisma.judgeFacultyReview.count({ where: { teamId: f.team.id } })).toBe(2);
});

it("API-170 never changes LOCKED assignments or their scores", async () => {
  const f = await fixture();
  await f.put([{ faculty: "Khoa đối chiếu", kind: "SAME_FACULTY", reason: "Khai báo khoa" }]);
  const assignment = await f.assignment();
  await prisma.judgeAssignment.update({
    where: { id: assignment.id },
    data: { status: "LOCKED" },
  });
  const score = await prisma.score.create({
    data: {
      assignmentId: assignment.id,
      submissionId: assignment.submissionId,
      status: "LOCKED",
      average: 9,
      lockedAt: NOW,
    },
  });
  expect((await f.facultyReview("CONFLICT")).status).toBe(200);
  expect(
    await prisma.judgeAssignment.findUniqueOrThrow({ where: { id: assignment.id } }),
  ).toMatchObject({ status: "LOCKED" });
  expect(await prisma.score.findUniqueOrThrow({ where: { id: score.id } })).toEqual(score);
});

it("API-170 requires the whole roster for CLEARED and API-97 invalidates after member rejoin", async () => {
  const f = await fixture();
  await f.put([{ faculty: "Khoa đối chiếu", kind: "SAME_FACULTY", reason: "Khai báo khoa" }]);
  const otherMember = await createTestFactories(prisma).user();
  const otherMembership = await prisma.teamMember.create({
    data: {
      competitionId: f.competition.id,
      teamId: f.team.id,
      userId: otherMember.id,
      universityId: f.university.id,
      role: "MEMBER",
    },
  });
  expect((await f.facultyReview("CLEARED")).status).toBe(409);
  expect((await f.facultyReview("CLEARED", [f.teamMember.id, otherMembership.id])).status).toBe(
    200,
  );
  expect(await (await f.list()).json()).toMatchObject([
    { facultyReviews: [{ teamId: f.team.id, status: "CLEARED" }] },
  ]);

  await prisma.teamMember.update({ where: { id: f.teamMember.id }, data: { leftAt: NOW } });
  const rejoinedUser = await createTestFactories(prisma).user();
  await prisma.teamMember.create({
    data: {
      competitionId: f.competition.id,
      teamId: f.team.id,
      userId: rejoinedUser.id,
      universityId: f.university.id,
      role: "MEMBER",
    },
  });
  expect(await (await f.list()).json()).toMatchObject([
    { facultyReviews: [{ teamId: f.team.id, status: "PENDING_REVIEW", reviewedAt: null }] },
  ]);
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
      expect.objectContaining({ teamId: f.team.id, status: "PENDING_REVIEW" }),
      expect.objectContaining({ teamId: newTeam.id, status: "PENDING_REVIEW" }),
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

it.each(["points", "overall", "comment"])(
  "rejects a stale lock after another tab changes %s",
  async (change) => {
    const f = await fixture(),
      s = await prepareScoring(f);
    const items = s.criteria.map((c) => ({ criterionId: c.id, value: 9, comment: "ok" }));
    const save = async () => {
      const response = await s.putScore(items, "first");
      expect(response.status).toBe(200);
      return ((await response.json()) as { revision: string }).revision;
    };
    const revision = await save();
    const lockWith = (rev: string) => {
      const req = s.request("POST", f.judgeSession.token);
      req.headers.set("X-Score-Revision", rev);
      return lockJudgeScore(req, s.params);
    };
    const next = await s.putScore(
      items.map((i) => ({
        ...i,
        value: change === "points" ? 8 : 9,
        comment: change === "comment" ? "new" : "ok",
      })),
      change === "overall" ? "new" : "first",
    );
    expect(next.status).toBe(200);
    const before = await readScoringState(s.assignment.id);
    const stale = await lockWith(revision);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ errorCode: "CONFLICT" });
    expect(await readScoringState(s.assignment.id)).toEqual(before);
    expect((await lockWith(((await next.json()) as { revision: string }).revision)).status).toBe(
      200,
    );
  },
);

it("SC-26 restricts official history and verdicts to active organizers of the submission", async () => {
  const f = await fixture(),
    s = await prepareScoring(f);
  const ctx = { params: Promise.resolve({ submissionId: f.submission.id }) };
  const handlers = reviewHandlers(
    () => prisma,
    () => NOW,
  );
  const read = apiRoute(readReviewEndpoint, handlers.get),
    write = apiRoute(writeReviewEndpoint, handlers.put);
  const actor = f.actorSession.token;
  const data = { note: "  Rà soát  ", verdict: "OK", version: 1 };
  const detail = await read(s.request("GET", actor), ctx);
  expect(detail.status).toBe(200);
  expect(await detail.json()).toMatchObject({
    version: 1,
    history: [{ version: 1 }],
    fields: { abstract: "Official submission" },
  });
  expect((await read(s.request("GET", actor, undefined, "?version=3"), ctx)).status).toBe(404);
  // Giám khảo thuộc cuộc thi nhưng không phải BTC: 403; người ngoài cuộc thi mới nhận 404 (ADR-44).
  expect((await read(s.request("GET", f.judgeSession.token), ctx)).status).toBe(403);
  expect((await write(s.request("PUT", f.judgeSession.token, data), ctx)).status).toBe(403);
  expect((await write(s.request("PUT", actor, { ...data, version: 2 }), ctx)).status).toBe(409);
  expect((await write(s.request("PUT", actor, { ...data, verdict: "INVALID" }), ctx)).status).toBe(
    400,
  );
  const noCsrf = s.request("PUT", actor, data);
  noCsrf.headers.delete("x-csrf-token");
  expect((await write(noCsrf, ctx)).status).toBe(403);
  expect((await write(s.request("PUT", actor, data), ctx)).status).toBe(200);
  await prisma.organizerMember.updateMany({
    where: { userId: f.actor.id },
    data: { revokedAt: NOW },
  });
  expect((await write(s.request("PUT", actor, { ...data, note: "changed" }), ctx)).status).toBe(
    404,
  );
  expect(await prisma.submission.findUnique({ where: { id: f.submission.id } })).toMatchObject({
    reviewNote: "Rà soát",
    reviewVerdict: "OK",
    reviewedById: f.actor.id,
    firstReviewSnapshotStatus: "SNAPSHOTTED",
    firstReviewVerdict: "OK",
    firstReviewAt: NOW,
  });
});

it("T-096 snapshots only a provable first OFFICIAL review once under concurrent writes", async () => {
  const f = await fixture(),
    s = await prepareScoring(f);
  const ctx = { params: Promise.resolve({ submissionId: f.submission.id }) };
  const write = apiRoute(
    writeReviewEndpoint,
    reviewHandlers(
      () => prisma,
      () => NOW,
    ).put,
  );
  const token = f.actorSession.token;
  const results = await Promise.all([
    write(s.request("PUT", token, { note: "first", verdict: "OK", version: 1 }), ctx),
    write(s.request("PUT", token, { note: "second", verdict: "NEEDS_ATTENTION", version: 1 }), ctx),
  ]);
  expect(results.map((response) => response.status)).toEqual([200, 200]);
  const afterRace = await prisma.submission.findUniqueOrThrow({ where: { id: f.submission.id } });
  expect(afterRace.firstReviewSnapshotStatus).toBe("SNAPSHOTTED");
  expect(["OK", "NEEDS_ATTENTION"]).toContain(afterRace.firstReviewVerdict);
  const immutableVerdict = afterRace.firstReviewVerdict;

  await write(
    s.request("PUT", token, {
      note: "later review",
      verdict: immutableVerdict === "OK" ? "NEEDS_ATTENTION" : "OK",
      version: 1,
    }),
    ctx,
  );
  const afterLaterReview = await prisma.submission.findUniqueOrThrow({
    where: { id: f.submission.id },
  });
  expect(afterLaterReview.firstReviewVerdict).toBe(immutableVerdict);
  expect(afterLaterReview.firstReviewSnapshotStatus).toBe("SNAPSHOTTED");
});

it("T-096 excludes legacy rows and marks an unobservable first review when only a later version remains", async () => {
  const legacy = await fixture(),
    legacyScore = await prepareScoring(legacy);
  await prisma.submission.update({
    where: { id: legacy.submission.id },
    data: { firstReviewSnapshotStatus: "LEGACY_UNKNOWN", reviewVerdict: "OK" },
  });
  const legacyWrite = apiRoute(
    writeReviewEndpoint,
    reviewHandlers(
      () => prisma,
      () => NOW,
    ).put,
  );
  await legacyWrite(
    legacyScore.request("PUT", legacy.actorSession.token, {
      note: "again",
      verdict: "NEEDS_ATTENTION",
      version: 1,
    }),
    { params: Promise.resolve({ submissionId: legacy.submission.id }) },
  );
  await expect(
    prisma.submission.findUniqueOrThrow({ where: { id: legacy.submission.id } }),
  ).resolves.toMatchObject({
    firstReviewSnapshotStatus: "LEGACY_UNKNOWN",
    firstReviewVerdict: null,
  });

  const later = await fixture(),
    laterScore = await prepareScoring(later);
  const versionOne = await prisma.submissionVersion.findFirstOrThrow({
    where: { submissionId: later.submission.id, versionNo: 1 },
  });
  await prisma.submissionVersion.create({
    data: {
      submissionId: later.submission.id,
      versionNo: 2,
      content: versionOne.content as Prisma.InputJsonValue,
      source: "LINK_FIX",
      createdById: versionOne.createdById,
    },
  });
  await prisma.submission.update({
    where: { id: later.submission.id },
    data: { currentVersionNo: 2, submittedVersionNo: 2 },
  });
  const laterWrite = apiRoute(
    writeReviewEndpoint,
    reviewHandlers(
      () => prisma,
      () => NOW,
    ).put,
  );
  const response = await laterWrite(
    laterScore.request("PUT", later.actorSession.token, {
      note: "late",
      verdict: "OK",
      version: 2,
    }),
    { params: Promise.resolve({ submissionId: later.submission.id }) },
  );
  expect(response.status).toBe(200);
  await expect(
    prisma.submission.findUniqueOrThrow({ where: { id: later.submission.id } }),
  ).resolves.toMatchObject({
    firstReviewSnapshotStatus: "UNOBSERVABLE",
    firstReviewVerdict: null,
    firstReviewAt: NOW,
  });
});
