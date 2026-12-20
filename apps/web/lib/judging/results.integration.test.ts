import { appendAuditLog, type PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { publishDueRound, requestResultsPublish } from "@ud-nexus/results-publisher";
import { afterAll, beforeAll, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken, SESSION_COOKIE } from "@/lib/auth/session";
import { getMyProfileEndpoint } from "@/lib/me/profile-endpoints";
import { createGetMyProfileHandler } from "@/lib/me/profile-handlers";

import {
  listRoundRankingsEndpoint,
  previewRoundDraftResultsEndpoint,
  saveRoundDraftResultsEndpoint,
} from "./results-endpoints";
import { createRoundResultsFixture } from "./results-fixture";
import {
  createListRoundRankingsHandler,
  createPreviewRoundDraftResultsHandler,
  createSaveRoundDraftResultsHandler,
} from "./results-handlers";

const now = new Date("2026-12-19T09:00:00Z");
let db: TestDatabase;
let prisma: PrismaClient;
beforeAll(async () => {
  db = await createTestDatabase("it_t064_results");
  prisma = db.prisma;
});
afterAll(async () => db?.drop());

const deps = { prisma: () => prisma, now: () => now, audit: appendAuditLog };
const rankings = apiRoute(listRoundRankingsEndpoint, createListRoundRankingsHandler(deps));
const save = apiRoute(saveRoundDraftResultsEndpoint, createSaveRoundDraftResultsHandler(deps));
const preview = apiRoute(
  previewRoundDraftResultsEndpoint,
  createPreviewRoundDraftResultsHandler(deps),
);
const profile = apiRoute(getMyProfileEndpoint, createGetMyProfileHandler(deps));

async function headersFor(user: { id: string; systemRole: string }) {
  const session = await createSession(prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    now,
    userAgent: "Vitest",
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    "x-csrf-token": deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
}

async function fixture() {
  const f = await createRoundResultsFixture(prisma, now);
  const headers = await headersFor(f.organizer);
  const context = { params: Promise.resolve({ roundId: f.round.id }) };
  const base = `http://localhost/api/v1/organizer/rounds/${f.round.id}`;
  return {
    ...f,
    context,
    base,
    headers,
    get: (path: string, h: HeadersInit = headers) => new Request(`${base}/${path}`, { headers: h }),
    put: (body: unknown = f.payload, h: HeadersInit = headers) =>
      new Request(`${base}/results`, { method: "PUT", headers: h, body: JSON.stringify(body) }),
  };
}

async function expectError(response: Response, status: number, errorCode: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ errorCode });
}

it("exposes an unresolved tie, audits the decision, and hides saved drafts from students", async () => {
  const f = await fixture();
  const [a, b, c] = f.teams;
  const ranked = await rankings(f.get("rankings"), f.context);
  expect(ranked.status).toBe(200);
  const rankingBody = (await ranked.json()) as {
    tieGroups: { rank: number; teamIds: string[] }[];
    data: { teamId: string; rank: number; tieNeedsDecision: boolean }[];
  };
  expect(rankingBody.tieGroups).toEqual([{ rank: 1, teamIds: [a!.id, b!.id].sort() }]);
  expect(rankingBody.data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ teamId: a!.id, rank: 1, tieNeedsDecision: true }),
      expect.objectContaining({ teamId: b!.id, rank: 1, tieNeedsDecision: true }),
    ]),
  );

  const missingDecision = await save(f.put({ ...f.payload, tieDecisions: [] }), f.context);
  expect(missingDecision.status).toBe(400);
  const missingDecisionBody = (await missingDecision.json()) as {
    errorCode: string;
    hint: string;
  };
  expect(missingDecisionBody.errorCode).toBe("VALIDATION_ERROR");
  expect(missingDecisionBody.hint).toContain("QT9 chưa đặc tả");

  const saved = await save(f.put(), f.context);
  expect(saved.status).toBe(200);
  const staged = (await saved.json()) as { data: { resultId: string }[] };
  expect(staged.data).toMatchObject([
    { teamId: b!.id, internalRank: 1, status: "STAGED" },
    { teamId: a!.id, internalRank: 2, tieBreakNote: f.payload.tieDecisions[0]!.reason },
    { teamId: c!.id, internalRank: 3, tieBreakNote: null },
  ]);
  expect(
    await prisma.competition.findUniqueOrThrow({ where: { id: f.competition.id } }),
  ).toMatchObject({ status: "RESULTS_STAGED" });
  expect(
    await prisma.auditLog.findFirst({
      where: { targetId: f.round.id, action: "RESULT_TIE_DECIDED" },
    }),
  ).toMatchObject({
    reason: f.payload.tieDecisions[0]!.reason,
    afterData: { orderedTeamIds: [b!.id, a!.id] },
  });

  const organizerPreview = await preview(f.get("results/preview"), f.context);
  expect(organizerPreview.headers.get("cache-control")).toBe("private, no-store");
  const layers = (await organizerPreview.json()) as {
    publicLayer: { teamId: string }[];
    privateLayer: unknown[];
  };
  expect(layers.publicLayer.map((row) => row.teamId)).toEqual([a!.id, b!.id]);
  expect(layers.publicLayer[0]).toEqual({
    teamId: a!.id,
    teamName: a!.name,
    outcome: "AWARDED",
    awardTitle: "Giải thử nghiệm",
    publicSummary: "Tóm tắt công khai",
  });
  expect(layers.privateLayer).toHaveLength(3);
  expect(layers.privateLayer[0]).toEqual({
    resultId: staged.data[1]!.resultId,
    teamId: a!.id,
    teamName: a!.name,
    outcome: "AWARDED",
    awardTitle: "Giải thử nghiệm",
    councilComment: "Nhận xét riêng",
  });

  const student = await headersFor(f.student);
  await expectError(await rankings(f.get("rankings", student), f.context), 404, "NOT_FOUND");
  await expectError(await preview(f.get("results/preview", student), f.context), 404, "NOT_FOUND");
  await expectError(await save(f.put(f.payload, student), f.context), 404, "NOT_FOUND");
  const myProfile = () => profile(new Request("http://localhost/api/v1/me", { headers: student }));
  expect(await (await myProfile()).json()).toMatchObject({ achievements: [] });

  const repeated = await save(f.put(), f.context);
  expect(await repeated.json()).toEqual(staged);
  expect(
    await prisma.auditLog.count({ where: { targetId: f.round.id, action: "RESULT_TIE_DECIDED" } }),
  ).toBe(1);
  await prisma.competitionResult.updateMany({
    where: { roundId: f.round.id },
    data: { status: "PUBLISHED", publishedAt: now },
  });
  expect(await (await myProfile()).json()).toMatchObject({
    achievements: [{ awardTitle: "Giải thử nghiệm" }],
  });
  await expectError(await save(f.put(), f.context), 409, "RESULTS_ALREADY_PUBLISHED");
});

it("rejects missing CSRF, another unit, invalid results, and invalid or missing decisions", async () => {
  const f = await fixture();
  const missingCsrf = new Headers(f.headers);
  missingCsrf.delete("x-csrf-token");
  await expectError(await save(f.put(f.payload, missingCsrf), f.context), 403, "CSRF_INVALID");
  const factories = createTestFactories(prisma);
  const otherOrganizer = await factories.user({ systemRole: "STAFF" });
  const otherUnit = await factories.organizerUnit({ contactUserId: otherOrganizer.id });
  await prisma.organizerMember.create({
    data: { organizerUnitId: otherUnit.id, userId: otherOrganizer.id, role: "LEAD" },
  });
  await expectError(
    await preview(f.get("results/preview", await headersFor(otherOrganizer)), f.context),
    404,
    "NOT_FOUND",
  );
  const withoutAward = f.payload.results.map((row) => ({ ...row, awardTitle: null }));
  for (const bad of [
    { ...f.payload, results: withoutAward },
    { ...f.payload, results: f.payload.results.slice(1) },
    { ...f.payload, tieDecisions: [] },
    { ...f.payload, tieDecisions: [{ ...f.payload.tieDecisions[0], reason: " " }] },
    {
      ...f.payload,
      tieDecisions: [
        { ...f.payload.tieDecisions[0], orderedTeamIds: [f.teams[0]!.id, f.teams[2]!.id] },
      ],
    },
  ]) {
    await expectError(await save(f.put(bad), f.context), 400, "VALIDATION_ERROR");
  }
  expect(await prisma.competitionResult.count({ where: { roundId: f.round.id } })).toBe(0);
});

it("excludes draft, unlocked, replaced and ineligible scores", async () => {
  const f = await fixture();
  const score = f.teams[0]!.scores[0]!;
  await prisma.score.update({
    where: { id: score.id },
    data: { status: "UNLOCKED", unlockReason: "Cập nhật" },
  });
  await expectError(await rankings(f.get("rankings"), f.context), 409, "SCORING_INCOMPLETE");
  await expectError(await save(f.put(), f.context), 409, "SCORING_INCOMPLETE");
  await prisma.score.update({ where: { id: score.id }, data: { status: "DRAFT" } });
  await expectError(await rankings(f.get("rankings"), f.context), 409, "SCORING_INCOMPLETE");
  await prisma.score.update({ where: { id: score.id }, data: { status: "LOCKED" } });
  await prisma.judgeAssignment.update({
    where: { id: score.assignmentId },
    data: { status: "REPLACED" },
  });
  await expectError(await rankings(f.get("rankings"), f.context), 409, "SCORING_INCOMPLETE");
  await prisma.judgeAssignment.update({
    where: { id: score.assignmentId },
    data: { status: "LOCKED" },
  });
  const conflict = await prisma.judgeConflict.create({
    data: {
      competitionId: f.competition.id,
      judgeId: f.judges[0]!.id,
      teamId: f.teams[0]!.id,
      kind: "OTHER",
      reason: "Có COI",
    },
  });
  await expectError(await rankings(f.get("rankings"), f.context), 409, "SCORING_INCOMPLETE");
  await prisma.judgeConflict.delete({ where: { id: conflict.id } });
  expect((await save(f.put(), f.context)).status).toBe(200);
});

it("rolls back all staged rows and the audit when writing the audit fails", async () => {
  const f = await fixture();
  const brokenSave = apiRoute(
    saveRoundDraftResultsEndpoint,
    createSaveRoundDraftResultsHandler({
      ...deps,
      audit: async (...args) => {
        await appendAuditLog(...args);
        throw new Error("audit rollback test");
      },
    }),
  );
  await expectError(await brokenSave(f.put(), f.context), 500, "INTERNAL_ERROR");
  expect(await prisma.competitionResult.count({ where: { roundId: f.round.id } })).toBe(0);
  expect(await prisma.auditLog.count({ where: { targetId: f.round.id } })).toBe(0);
});

it.each([
  { roundStatus: "OPEN", competitionStatus: "JUDGING" },
  { roundStatus: "CLOSED", competitionStatus: "JUDGING" },
  { roundStatus: "DONE", competitionStatus: "JUDGING" },
  { roundStatus: "JUDGING", competitionStatus: "DRAFT" },
  { roundStatus: "JUDGING", competitionStatus: "ARCHIVED" },
  { roundStatus: "JUDGING", competitionStatus: "RESULTS_PUBLISHED" },
  { roundStatus: "DONE", competitionStatus: "RESULTS_STAGED" },
  { roundStatus: "JUDGING", competitionStatus: "PUBLISHED" },
] as const)(
  "rejects invalid final-round state $roundStatus/$competitionStatus without writes",
  async ({ roundStatus, competitionStatus }) => {
    const f = await fixture();
    expect((await save(f.put(), f.context)).status).toBe(200);
    await prisma.round.update({ where: { id: f.round.id }, data: { status: roundStatus } });
    await prisma.competition.update({
      where: { id: f.competition.id },
      data: { status: competitionStatus },
    });
    const resultsBefore = await prisma.competitionResult.findMany({
      where: { roundId: f.round.id },
      orderBy: { teamId: "asc" },
    });
    const auditsBefore = await prisma.auditLog.findMany({ where: { targetId: f.round.id } });
    const changed = {
      ...f.payload,
      tieDecisions: [{ ...f.payload.tieDecisions[0]!, reason: "Khác" }],
    };
    await expectError(await save(f.put(changed), f.context), 409, "CONFLICT");
    expect(
      await prisma.competitionResult.findMany({
        where: { roundId: f.round.id },
        orderBy: { teamId: "asc" },
      }),
    ).toEqual(resultsBefore);
    expect(await prisma.auditLog.findMany({ where: { targetId: f.round.id } })).toEqual(
      auditsBefore,
    );
    expect(
      await prisma.competition.findUniqueOrThrow({ where: { id: f.competition.id } }),
    ).toMatchObject({ status: competitionStatus });
  },
);

it("allows intermediate-round draft saves and retries while the competition remains published", async () => {
  const f = await fixture();
  await prisma.round.create({
    data: {
      competitionId: f.competition.id,
      seq: 2,
      name: "Round 2",
      status: "UPCOMING",
      opensAt: now,
      submissionDeadline: new Date(now.getTime() + 86_400_000),
    },
  });
  await prisma.competition.update({
    where: { id: f.competition.id },
    data: { status: "PUBLISHED" },
  });
  const first = await save(f.put(), f.context);
  expect(first.status).toBe(200);
  const saved: unknown = await first.json();
  const retry = await save(f.put(), f.context);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual(saved);
  expect(
    await prisma.competition.findUniqueOrThrow({ where: { id: f.competition.id } }),
  ).toMatchObject({ status: "PUBLISHED" });
  expect(
    await prisma.auditLog.count({ where: { targetId: f.round.id, action: "RESULT_TIE_DECIDED" } }),
  ).toBe(1);
});

it.each(["awardTitle", "publicSummary", "councilComment", "reason"] as const)(
  "rejects a NUL in %s without changing saved results or audit",
  async (field) => {
    const f = await fixture();
    expect((await save(f.put(), f.context)).status).toBe(200);
    const beforeResults = await prisma.competitionResult.findMany({
      where: { roundId: f.round.id },
      orderBy: { teamId: "asc" },
    });
    const beforeAudits = await prisma.auditLog.findMany({ where: { targetId: f.round.id } });
    const payload = {
      ...f.payload,
      results: f.payload.results.map((row, i) =>
        i === 0 && field !== "reason" ? { ...row, [field]: "a\u0000b" } : row,
      ),
      tieDecisions: f.payload.tieDecisions.map((decision) =>
        field === "reason" ? { ...decision, reason: "a\u0000b" } : decision,
      ),
    };
    await expectError(await save(f.put(payload), f.context), 400, "VALIDATION_ERROR");
    expect(
      await prisma.competitionResult.findMany({
        where: { roundId: f.round.id },
        orderBy: { teamId: "asc" },
      }),
    ).toEqual(beforeResults);
    expect(await prisma.auditLog.findMany({ where: { targetId: f.round.id } })).toEqual(
      beforeAudits,
    );
  },
);

it("marks a snapshot stale after unlock and re-lock until the organizer saves again", async () => {
  const f = await fixture();
  const check = async (stale: boolean) => {
    const response = await preview(f.get("results/preview"), f.context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ stale });
  };
  await check(false);
  expect((await save(f.put(), f.context)).status).toBe(200);
  await check(false);
  const score = f.teams[2]!.scores[0]!;
  await prisma.score.update({
    where: { id: score.id },
    data: { status: "UNLOCKED", unlockReason: "Review" },
  });
  await check(true);
  await prisma.score.update({
    where: { id: score.id },
    data: {
      status: "LOCKED",
      lockedAt: new Date(now.getTime() + 60000),
      average: 10,
      scoreItems: { updateMany: { where: {}, data: { value: 10 } } },
    },
  });
  await check(true);
  expect((await save(f.put(), f.context)).status).toBe(200);
  await check(false);
  await prisma.round.update({ where: { id: f.round.id }, data: { stagedScoringDigest: null } });
  await check(true);
});

it("publishes exactly the saved draft and locks edits while API-104 has a schedule (T-065)", async () => {
  const f = await fixture();
  expect((await save(f.put(), f.context)).status).toBe(200);
  const publish = (extra: { publishAt?: Date; cancelSchedule?: boolean } = {}) =>
    requestResultsPublish(prisma, {
      roundId: f.round.id,
      actorId: f.organizer.id,
      actorRole: "LEAD",
      publishAt: extra.publishAt ?? null,
      cancelSchedule: extra.cancelSchedule,
      now,
    });
  const publishAt = new Date(now.getTime() + 3_600_000);
  expect(await publish({ publishAt })).toMatchObject({ status: "SCHEDULED" });

  const staged = () =>
    prisma.competitionResult.findMany({
      where: { roundId: f.round.id },
      orderBy: { teamId: "asc" },
      select: { teamId: true, status: true, outcome: true, councilComment: true },
    });
  const before = await staged();
  await expectError(await save(f.put(), f.context), 409, "CONFLICT");
  expect(await staged()).toEqual(before);

  expect(await publish({ cancelSchedule: true })).toMatchObject({ status: "CANCELLED" });
  expect((await save(f.put(), f.context)).status).toBe(200);
  expect(await publish({ publishAt })).toMatchObject({ status: "SCHEDULED" });
  expect(await publishDueRound(prisma, { roundId: f.round.id, now: publishAt })).toMatchObject({
    status: "PUBLISHED",
    resultCount: f.payload.results.length,
  });
  expect((await staged()).every((row) => row.status === "PUBLISHED")).toBe(true);
  await expectError(await save(f.put(), f.context), 409, "RESULTS_ALREADY_PUBLISHED");
});

it("refuses to publish until unlocked scores are locked again and the draft is re-saved (#304)", async () => {
  const f = await fixture();
  expect((await save(f.put(), f.context)).status).toBe(200);
  const publish = () =>
    requestResultsPublish(prisma, {
      roundId: f.round.id,
      actorId: f.organizer.id,
      actorRole: "LEAD",
      publishAt: null,
      now,
    });
  const score = f.teams[0]!.scores[0]!;
  // Same rows API-100 changes when an organizer unlocks a scorecard.
  await prisma.score.update({
    where: { id: score.id },
    data: { status: "UNLOCKED", unlockedById: f.organizer.id, unlockReason: "Rescore" },
  });
  await prisma.judgeAssignment.update({
    where: { id: score.assignmentId },
    data: { status: "IN_PROGRESS" },
  });
  await expect(publish()).rejects.toMatchObject({ errorCode: "SCORES_NOT_FINALIZED" });

  await prisma.score.update({
    where: { id: score.id },
    data: { status: "LOCKED", lockedAt: new Date(now.getTime() + 60_000) },
  });
  await prisma.judgeAssignment.update({
    where: { id: score.assignmentId },
    data: { status: "LOCKED" },
  });
  const stale = (await (await preview(f.get("results/preview"), f.context)).json()) as {
    stale: boolean;
  };
  expect(stale.stale).toBe(true);
  await expect(publish()).rejects.toMatchObject({ errorCode: "SCORES_NOT_FINALIZED" });

  expect((await save(f.put(), f.context)).status).toBe(200);
  expect(await publish()).toMatchObject({ status: "PUBLISHED" });
});
