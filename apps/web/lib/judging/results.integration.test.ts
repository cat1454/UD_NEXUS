import { appendAuditLog, type PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { publishDueRound, requestResultsPublish } from "@ud-nexus/results-publisher";
import { finalizeRoundScoring } from "@ud-nexus/results-publisher/testing";
import { participatingTeams } from "@/lib/submissions/round-eligibility";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken, SESSION_COOKIE } from "@/lib/auth/session";
import { getMyProfileEndpoint } from "@/lib/me/profile-endpoints";
import { createGetMyProfileHandler } from "@/lib/me/profile-handlers";
import { getPublicResultsEndpoint } from "@/lib/results/endpoints";
import { createPublicResultsHandler } from "@/lib/results/public-handler";
import { teamResultsRoutes } from "@/lib/results/team-results-handlers";

import {
  readCouncilEndpoint,
  changeCouncilEndpoint,
  listRoundRankingsEndpoint,
  previewRoundDraftResultsEndpoint,
  saveRoundDraftResultsEndpoint,
} from "./results-endpoints";
import { createCouncilReader, createCouncilWriter } from "./council-handlers";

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
  expect(missingDecisionBody.hint).toContain("Các đội vẫn bằng điểm");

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
    awardTitle: "Giải Nhất",
    medal: "GOLD",
    publicSummary: "Tóm tắt công khai",
  });
  expect(layers.privateLayer).toHaveLength(3);
  expect(layers.privateLayer[0]).toEqual({
    resultId: staged.data[1]!.resultId,
    teamId: a!.id,
    teamName: a!.name,
    outcome: "AWARDED",
    awardTitle: "Giải Nhất",
    medal: "GOLD",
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
    achievements: [{ awardTitle: "Giải Nhất" }],
  });
  // Mức giải (#359) giữ nguyên khi công bố; CSDL chặn mức giải cho đội không đạt giải.
  expect(
    await prisma.competitionResult.findMany({
      where: { roundId: f.round.id },
      orderBy: { outcome: "asc" },
      select: { outcome: true, medal: true },
    }),
  ).toEqual([
    { outcome: "ADVANCED", medal: null },
    { outcome: "AWARDED", medal: "GOLD" },
    { outcome: "ELIMINATED", medal: null },
  ]);
  await expect(
    prisma.competitionResult.updateMany({
      where: { roundId: f.round.id, outcome: "ADVANCED" },
      data: { medal: "SILVER" },
    }),
  ).rejects.toThrow(/ck_results_medal/);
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
  const withoutAward = f.payload.results.map((row) => ({ ...row, medal: null }));
  const medalWithoutAward = f.payload.results.map((row) =>
    row.outcome === "ADVANCED" ? { ...row, medal: "SILVER" } : row,
  );
  const unknownMedal = f.payload.results.map((row) =>
    row.outcome === "AWARDED" ? { ...row, medal: "PLATINUM" } : row,
  );
  for (const bad of [
    { ...f.payload, results: withoutAward },
    { ...f.payload, results: medalWithoutAward },
    { ...f.payload, results: unknownMedal },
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

it("rút giám khảo sau khi khóa điểm vẫn tính điểm đã khóa, trừ khi có xung đột (API-168)", async () => {
  const f = await fixture();
  const judge = f.judges[0]!;
  const ranked = async () => {
    const response = await rankings(f.get("rankings"), f.context);
    expect(response.status).toBe(200);
    return (await response.json()) as unknown;
  };
  const before = await ranked();
  await prisma.invitation.updateMany({
    where: { competitionId: f.competition.id, acceptedById: judge.id },
    data: { status: "REVOKED", revokedAt: new Date(), revokedById: f.organizer.id },
  });
  expect(await ranked()).toEqual(before);
  expect((await save(f.put(), f.context)).status).toBe(200);

  await prisma.judgeConflict.create({
    data: {
      competitionId: f.competition.id,
      judgeId: judge.id,
      teamId: f.teams[0]!.id,
      kind: "OTHER",
      reason: "Có COI",
    },
  });
  await expectError(await rankings(f.get("rankings"), f.context), 409, "SCORING_INCOMPLETE");
});

it("loại điểm của GVHD đã nhận hướng dẫn trước khi khóa, giữ điểm nếu nhận hướng dẫn về sau", async () => {
  const f = await fixture();
  const judge = f.judges[0]!;
  const lockedAt = f.teams[0]!.scores[0]!.lockedAt!;
  const project = await prisma.researchProject.create({
    data: {
      leadId: f.student.id,
      advisorId: judge.id,
      title: "Phát triển sau cuộc thi",
      summary: "Tóm tắt",
    },
  });
  await prisma.researchCompetitionLink.create({
    data: {
      projectId: project.id,
      teamId: f.teams[0]!.id,
      competitionId: f.competition.id,
      direction: "TO_RESEARCH",
    },
  });
  const decision = await prisma.researchDecision.create({
    data: {
      projectId: project.id,
      actorId: judge.id,
      stage: "ADVISOR",
      approved: true,
      createdAt: new Date(lockedAt.getTime() + 1000),
    },
  });
  expect((await rankings(f.get("rankings"), f.context)).status).toBe(200);

  await prisma.researchDecision.update({
    where: { id: decision.id },
    data: { createdAt: new Date(lockedAt.getTime() - 1000) },
  });
  await expectError(await rankings(f.get("rankings"), f.context), 409, "SCORING_INCOMPLETE");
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

  // BTC mở lại vòng đã công bố vẫn xem được đúng nội dung đã phát hành (T-119).
  const layers = (await (await preview(f.get("results/preview"), f.context)).json()) as {
    stale: boolean;
    publishedAt: string | null;
    publicLayer: unknown[];
    privateLayer: unknown[];
  };
  expect(layers).toMatchObject({ stale: false, publishedAt: publishAt.toISOString() });
  expect(layers.publicLayer).toHaveLength(2);
  expect(layers.privateLayer).toHaveLength(f.payload.results.length);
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

it("keeps a legacy selection below the cutoff without council metadata or audit", async () => {
  const f = await fixture();
  expect(f.competition.councilRequired).toBe(false);
  const results = f.payload.results.map((row, i) =>
    i === 1 ? { teamId: row.teamId, outcome: "ELIMINATED" } : row,
  );
  const response = await save(f.put({ ...f.payload, results }), f.context);
  expect(response.status).toBe(200);
  expect(await response.json()).not.toHaveProperty("councilVersion");
  expect(
    await prisma.auditLog.count({
      where: { targetId: f.round.id, action: "COUNCIL_DRAFT_SAVED" },
    }),
  ).toBe(0);
});

it("checks final awards against resolved ranks and rolls back invalid edits (T-335)", async () => {
  const f = await councilFixture();
  const roundId = f.round.id;
  const [a, b, c] = f.teams;
  const results = [
    { teamId: c!.id, outcome: "ELIMINATED" },
    { teamId: b!.id, outcome: "ELIMINATED" },
    f.payload.results[0]!,
  ];
  const draft = { results, councilVersion: 0, tieDecisions: f.payload.tieDecisions };
  const councilReason = "Sản phẩm đã được triển khai";
  const response = await save(
    f.put({ ...draft, councilReason: `  ${councilReason}  ` }),
    f.context,
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    councilVersion: 1,
    data: [
      { teamId: b!.id, internalRank: 1, averageScore: 8, outcome: "ELIMINATED" },
      {
        teamId: a!.id,
        internalRank: 2,
        averageScore: 8,
        outcome: "AWARDED",
        tieBreakNote: draft.tieDecisions[0]!.reason,
      },
      { teamId: c!.id, internalRank: 3, averageScore: 7, outcome: "ELIMINATED" },
    ],
  });
  const snapshot = async () => ({
    round: await prisma.round.findUniqueOrThrow({ where: { id: roundId } }),
    rows: await prisma.competitionResult.findMany({
      where: { roundId },
      orderBy: { teamId: "asc" },
    }),
    audit: await prisma.auditLog.findMany({ where: { targetId: roundId }, orderBy: { id: "asc" } }),
  });
  const before = await snapshot();
  expect(before.round).toMatchObject({ councilVersion: 1, councilReason });
  expect(before.audit.filter((entry) => entry.action === "COUNCIL_DRAFT_SAVED")).toMatchObject([
    { reason: councilReason, afterData: { exceptions: [b!.id, a!.id] } },
  ]);
  const edit = { ...draft, councilVersion: 1, results: [...results].reverse() };
  for (const invalid of [
    edit,
    { ...edit, councilReason: null },
    { ...edit, councilReason: "  " },
    { ...edit, councilReason, results: f.payload.results },
    { ...edit, councilReason, results: [{ ...results[0], internalRank: 1 }, ...results.slice(1)] },
  ]) {
    await expectError(await save(f.put(invalid), f.context), 400, "VALIDATION_ERROR");
  }
  expect(await snapshot()).toEqual(before);
  const layers = (await (await preview(f.get("results/preview"), f.context)).json()) as {
    council: { reason: string };
    publicLayer: unknown[];
    privateLayer: unknown[];
  };
  expect(layers.council.reason).toBe(councilReason);
  for (const layer of [layers.publicLayer, layers.privateLayer]) {
    expect(JSON.stringify(layer)).not.toContain(councilReason);
    expect(JSON.stringify(layer)).not.toContain(draft.tieDecisions[0]!.reason);
  }
});

it("requires a reason when medals contradict the resolved ranks (T-335)", async () => {
  const f = await councilFixture();
  const [a, b, c] = f.teams;
  // Thứ hạng sau phá hòa: B, A, C.
  const award = (teamId: string, medal: string) => ({
    teamId,
    outcome: "AWARDED",
    medal,
  });
  const draft = { councilVersion: 0, tieDecisions: f.payload.tieDecisions };
  const swapped = [award(a!.id, "GOLD"), award(b!.id, "SILVER"), award(c!.id, "BRONZE")];
  await expectError(
    await save(f.put({ ...draft, results: swapped }), f.context),
    400,
    "VALIDATION_ERROR",
  );
  expect(await prisma.competitionResult.count({ where: { roundId: f.round.id } })).toBe(0);

  const councilReason = "Sản phẩm đã được triển khai";
  const saved = await save(f.put({ ...draft, results: swapped, councilReason }), f.context);
  expect(saved.status).toBe(200);
  const inOrder = [award(b!.id, "GOLD"), award(a!.id, "SILVER"), award(c!.id, "BRONZE")];
  const reordered = await save(f.put({ ...draft, councilVersion: 1, results: inOrder }), f.context);
  expect(reordered.status).toBe(200);
  const audit = await prisma.auditLog.findMany({
    where: { targetId: f.round.id, action: "COUNCIL_DRAFT_SAVED" },
    orderBy: { id: "asc" },
  });
  const exceptionsByReason = audit.map(({ reason, afterData }) => [
    reason,
    (afterData as { exceptions: string[] }).exceptions,
  ]);
  expect(exceptionsByReason).toHaveLength(2);
  expect(exceptionsByReason).toEqual(
    expect.arrayContaining([
      [councilReason, [b!.id, a!.id]],
      [null, []],
    ]),
  );
});

it("uses the next round and exactly the eligible teams for advancement (T-335)", async () => {
  const f = await councilFixture();
  const competitionId = f.competition.id;
  await prisma.round.create({
    data: {
      competitionId,
      seq: 2,
      name: "Next",
      opensAt: now,
      submissionDeadline: new Date(now.getTime() + 86_400_000),
    },
  });
  const [a, b, c] = f.teams;
  await prisma.team.update({ where: { id: c!.id }, data: { status: "WITHDRAWN" } });
  const outsider = await prisma.team.create({
    data: { competitionId, name: "No submission", source: "DIRECT" },
  });
  const out = { teamId: a!.id, outcome: "ELIMINATED" };
  const selected = { teamId: b!.id, outcome: "ADVANCED" };
  const put = (results: unknown[]) =>
    save(f.put({ ...f.payload, results, councilVersion: 0 }), f.context);
  for (const rows of [
    [selected],
    [out, selected, selected],
    [{ ...out, teamId: outsider.id }, selected],
    [{ ...out, teamId: c!.id }, selected],
    [out, { ...selected, outcome: "ELIMINATED" }],
    [f.payload.results[0], selected],
  ]) {
    await expectError(await put(rows), 400, "VALIDATION_ERROR");
  }
  expect(await f.roundState()).toMatchObject({ councilVersion: 0 });
  expect(await (await put([out, selected])).json()).toMatchObject({
    councilVersion: 1,
    data: [
      { ...selected, internalRank: 1 },
      { ...out, internalRank: 2 },
    ],
  });
});

it("requires independent, versioned approval and rechecks the approved draft when due", async () => {
  const f = await fixture();
  await prisma.competition.update({
    where: { id: f.competition.id },
    data: { councilRequired: true },
  });
  const chair = f.judges[0]!;
  const h = await headersFor(chair);
  const read = apiRoute(readCouncilEndpoint, createCouncilReader(deps));
  const change = apiRoute(changeCouncilEndpoint, createCouncilWriter(deps));
  const url = "http://localhost/api/v1/rounds/" + f.round.id + "/council";
  const act = (action: string, version: number, headers = f.headers, extra: object = {}) =>
    change(
      new Request(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ action, version, ...extra }),
      }),
      f.context,
    );
  const draft = {
    ...f.payload,
    councilVersion: 0,
    results: f.payload.results.map((x, i) =>
      i === 1 ? { teamId: x.teamId, outcome: "ELIMINATED" } : x,
    ),
  };
  await expectError(await save(f.put(draft), f.context), 400, "VALIDATION_ERROR");
  const body = { ...draft, councilReason: "Ưu tiên bản thử nghiệm đã vận hành" };
  expect((await save(f.put(body), f.context)).status).toBe(200);
  await expectError(await save(f.put(body), f.context), 409, "CONFLICT");
  const publish = (publishAt: Date | null) =>
    requestResultsPublish(prisma, {
      roundId: f.round.id,
      actorId: f.organizer.id,
      actorRole: "LEAD",
      publishAt,
      now,
    });
  await expect(publish(null)).rejects.toMatchObject({ errorCode: "CONFLICT" });
  const blocked = await prisma.judgeConflict.create({
    data: {
      competitionId: f.competition.id,
      judgeId: f.judges[1]!.id,
      teamId: f.teams[0]!.id,
      kind: "OTHER",
      reason: "Có liên quan tới đội",
    },
  });
  expect((await act("ASSIGN", 1, f.headers, { chairId: f.judges[1]!.id })).status).toBe(409);
  await prisma.judgeConflict.delete({ where: { id: blocked.id } });
  expect((await act("ASSIGN", 1, f.headers, { chairId: chair.id })).status).toBe(200);
  expect((await act("SUBMIT", 2)).status).toBe(200);
  const student = await headersFor(f.student);
  expect((await read(new Request(url, { headers: student }), f.context)).status).toBe(404);
  expect((await read(new Request(url, { headers: h }), f.context)).status).toBe(200);
  expect((await act("APPROVE", 3)).status).toBe(403);
  expect((await act("RETURN", 3, h, { reason: "Bổ sung nhận xét" })).status).toBe(200);
  expect((await save(f.put({ ...body, councilVersion: 4 }), f.context)).status).toBe(200);
  expect((await act("SUBMIT", 5)).status).toBe(200);
  const approvals = await Promise.all([act("APPROVE", 6, h), act("APPROVE", 6, h)]);
  expect(approvals.map((a) => a.status).sort()).toEqual([200, 409]);
  const due = new Date(now.getTime() + 3600000);
  await publish(due);
  await prisma.competitionResult.updateMany({
    where: { roundId: f.round.id },
    data: { publicSummary: "changed" },
  });
  expect(await publishDueRound(prisma, { roundId: f.round.id, now: due })).toMatchObject({
    status: "APPROVAL_INVALID",
  });
  expect(await prisma.round.findUnique({ where: { id: f.round.id } })).toMatchObject({
    resultsPublishAt: null,
    councilState: "DRAFT",
  });
  expect((await save(f.put({ ...body, councilVersion: 8 }), f.context)).status).toBe(200);
  expect((await act("SUBMIT", 9)).status).toBe(200);
  expect((await act("APPROVE", 10, h)).status).toBe(200);
  expect(await publish(null)).toMatchObject({ status: "PUBLISHED" });

  const teamId = f.teams[0]!.id;
  const { slug } = f.competition;
  const teamResults = await teamResultsRoutes(deps.prisma, deps.now).list(
    new Request(`http://localhost/api/v1/teams/${teamId}/results`, { headers: student }),
    { params: Promise.resolve({ teamId }) },
  );
  const publicResults = await apiRoute(getPublicResultsEndpoint, createPublicResultsHandler(deps))(
    new Request(`http://localhost/api/v1/competitions/${slug}/results?roundId=${f.round.id}`),
    { params: Promise.resolve({ slug }) },
  );
  for (const result of [teamResults, publicResults]) {
    expect(result.status).toBe(200);
    const text = await result.text();
    expect(text).toContain("Giải Nhất");
    expect(text).not.toContain("councilReason");
    expect(text).not.toContain(body.councilReason);
    expect(text).not.toContain(body.tieDecisions[0]!.reason);
  }
});

it("three rounds: only published selections advance, even below the score cutoff", async () => {
  const f = await fixture();
  const competitionId = f.competition.id;
  await prisma.competition.update({
    where: { id: competitionId },
    data: { councilRequired: true, status: "PUBLISHED" },
  });
  const chair = f.judges[0]!;
  const headers = await headersFor(chair);
  const change = apiRoute(changeCouncilEndpoint, createCouncilWriter(deps));
  const rounds = [f.round];
  for (const seq of [2, 3]) {
    rounds.push(
      await prisma.round.create({
        data: {
          competitionId,
          seq,
          name: "Round " + seq,
          opensAt: now,
          submissionDeadline: new Date(now.getTime() + 86400000 * seq),
        },
      }),
    );
  }
  const [a, b, c] = f.teams.map((t) => t.id) as [string, string, string];
  for (const r of rounds) {
    const roundId = r.id;
    const ctx = { params: Promise.resolve({ roundId }) };
    const final = r.seq === 3;
    const teamIds = r.seq === 1 ? [a, b, c] : r.seq === 2 ? [a, c] : [c];
    if (r.seq > 1) {
      const eligible = await prisma.team.findMany({
        where: participatingTeams(competitionId, r.seq),
        select: { id: true },
      });
      expect(eligible.map((x) => x.id).sort()).toEqual([...teamIds].sort());
      await prisma.round.update({ where: { id: roundId }, data: { status: "JUDGING" } });
      if (final)
        await prisma.competition.update({
          where: { id: competitionId },
          data: { status: "JUDGING" },
        });
      for (const teamId of teamIds)
        await prisma.submission.create({ data: { roundId, teamId, status: "UNDER_REVIEW" } });
      await finalizeRoundScoring(prisma, roundId, now);
    }
    const results = teamIds.map((teamId) => ({
      teamId,
      ...(final
        ? { outcome: "AWARDED", medal: "GOLD" }
        : { outcome: teamId === c || (r.seq === 1 && teamId === a) ? "ADVANCED" : "ELIMINATED" }),
    }));
    const payload = {
      results,
      councilVersion: 0,
      councilReason: "Sản phẩm vận hành thực tế",
      tieDecisions: final
        ? []
        : r.seq === 1
          ? f.payload.tieDecisions
          : [{ teamIds, orderedTeamIds: [c, a], reason: "Thử nghiệm thành công" }],
    };
    const url = "http://localhost/api/v1/rounds/" + roundId + "/council";
    const act = (action: string, version: number, extra: object = {}) =>
      change(
        new Request(url, {
          method: "POST",
          headers: action === "APPROVE" ? headers : f.headers,
          body: JSON.stringify({ action, version, ...extra }),
        }),
        ctx,
      );
    expect((await save(f.put(payload), ctx)).status).toBe(200);
    expect(await prisma.team.count({ where: participatingTeams(competitionId, r.seq + 1) })).toBe(
      0,
    );
    expect((await act("ASSIGN", 1, { chairId: chair.id })).status).toBe(200);
    expect((await act("SUBMIT", 2)).status).toBe(200);
    expect((await act("APPROVE", 3)).status).toBe(200);
    const due = r.seq === 2 ? new Date(now.getTime() + 60000) : null;
    await requestResultsPublish(prisma, {
      roundId,
      actorId: f.organizer.id,
      actorRole: "LEAD",
      publishAt: due,
      now,
    });
    if (due)
      expect(await publishDueRound(prisma, { roundId, now: due })).toMatchObject({
        status: "PUBLISHED",
      });
    await prisma.round.update({ where: { id: roundId }, data: { status: "DONE" } });
  }
  expect(await prisma.competition.findUnique({ where: { id: competitionId } })).toMatchObject({
    status: "RESULTS_PUBLISHED",
  });
});

async function councilFixture() {
  const f = await fixture();
  await prisma.competition.update({
    where: { id: f.competition.id },
    data: { councilRequired: true },
  });
  const chair = f.judges[0]!;
  const chairHeaders = await headersFor(chair);
  const url = `http://localhost/api/v1/rounds/${f.round.id}/council`;
  const read = apiRoute(readCouncilEndpoint, createCouncilReader(deps));
  const actWith =
    (councilDeps: typeof deps) =>
    (action: string, version: number, headers: HeadersInit = f.headers, extra: object = {}) =>
      apiRoute(changeCouncilEndpoint, createCouncilWriter(councilDeps))(
        new Request(url, {
          method: "POST",
          headers,
          body: JSON.stringify({ action, version, ...extra }),
        }),
        f.context,
      );
  // Vòng cuối: chỉ đội đầu đạt giải, hai đội còn lại dừng lại.
  const saveDraft = (councilVersion: number) =>
    save(
      f.put({
        ...f.payload,
        councilVersion,
        councilReason: "Ưu tiên bản thử nghiệm đã vận hành",
        results: f.payload.results.map((row, i) =>
          i === 0 ? row : { teamId: row.teamId, outcome: "ELIMINATED" },
        ),
      }),
      f.context,
    );
  const roundState = () =>
    prisma.round.findUniqueOrThrow({
      where: { id: f.round.id },
      select: {
        councilState: true,
        councilVersion: true,
        chairId: true,
        approvedAt: true,
        approvedDigest: true,
      },
    });
  return {
    ...f,
    chair,
    chairHeaders,
    act: actWith(deps),
    actWith,
    saveDraft,
    roundState,
    readAs: (headers: HeadersInit) => read(new Request(url, { headers }), f.context),
  };
}

it("lets only the organizer withdraw a submitted or approved draft before scheduling (T-338)", async () => {
  const f = await councilFixture();
  expect((await f.saveDraft(0)).status).toBe(200);
  expect((await f.act("ASSIGN", 1, f.headers, { chairId: f.chair.id })).status).toBe(200);
  await expectError(await f.act("WITHDRAW", 2), 409, "CONFLICT");

  expect((await f.act("SUBMIT", 2)).status).toBe(200);
  await expectError(await f.saveDraft(3), 409, "CONFLICT");
  await expectError(await f.act("WITHDRAW", 3, f.chairHeaders), 403, "FORBIDDEN");
  await expectError(await f.act("WITHDRAW", 3, await headersFor(f.student)), 404, "NOT_FOUND");
  await expectError(await f.act("WITHDRAW", 2), 409, "CONFLICT");
  expect(await f.roundState()).toMatchObject({
    councilState: "PENDING_APPROVAL",
    councilVersion: 3,
  });

  const cleared = { councilState: "DRAFT", approvedAt: null, approvedDigest: null };
  expect((await f.act("WITHDRAW", 3)).status).toBe(200);
  expect(await f.roundState()).toEqual({ ...cleared, councilVersion: 4, chairId: f.chair.id });
  await expectError(await f.act("APPROVE", 4, f.chairHeaders), 409, "CONFLICT");

  // Thu hồi sau khi đã duyệt làm mất hiệu lực xác nhận nên không công bố được.
  const publish = (publishAt: Date | null) =>
    requestResultsPublish(prisma, {
      roundId: f.round.id,
      actorId: f.organizer.id,
      actorRole: "LEAD",
      publishAt,
      now,
    });
  expect((await f.act("SUBMIT", 4)).status).toBe(200);
  expect((await f.act("APPROVE", 5, f.chairHeaders)).status).toBe(200);
  expect((await f.act("WITHDRAW", 6)).status).toBe(200);
  expect(await f.roundState()).toEqual({ ...cleared, councilVersion: 7, chairId: f.chair.id });
  await expect(publish(null)).rejects.toMatchObject({ errorCode: "CONFLICT" });

  // Đã hẹn giờ thì phải hủy lịch trước.
  expect((await f.act("SUBMIT", 7)).status).toBe(200);
  expect((await f.act("APPROVE", 8, f.chairHeaders)).status).toBe(200);
  await publish(new Date(now.getTime() + 3_600_000));
  await expectError(await f.act("WITHDRAW", 9), 409, "CONFLICT");
  expect(await f.roundState()).toMatchObject({ councilState: "APPROVED", councilVersion: 9 });
});

it("audits every council step in order and shows the history to organizers only (T-334, T-336)", async () => {
  const f = await councilFixture();
  const returnReason = "Bổ sung căn cứ xét chọn";
  const responses = [
    await f.saveDraft(0),
    await f.act("ASSIGN", 1, f.headers, { chairId: f.chair.id }),
    await f.act("SUBMIT", 2),
    await f.act("RETURN", 3, f.chairHeaders, { reason: returnReason }),
    await f.saveDraft(4),
    await f.act("SUBMIT", 5),
    await f.act("WITHDRAW", 6),
    await f.act("SUBMIT", 7),
    await f.act("APPROVE", 8, f.chairHeaders),
  ];
  expect(responses.map((r) => r.status)).toEqual(responses.map(() => 200));
  // Thao tác bị từ chối không để lại dấu vết như đã xảy ra.
  await expectError(await f.act("SUBMIT", 1), 409, "CONFLICT");

  const logs = await prisma.auditLog.findMany({
    where: { targetId: f.round.id, targetType: "ROUND", action: { startsWith: "COUNCIL_" } },
    orderBy: { id: "asc" },
  });
  const organizer = { actorId: f.organizer.id, actorRole: "LEAD" };
  const chair = { actorId: f.chair.id, actorRole: "JUDGE" };
  const draftReason = "Ưu tiên bản thử nghiệm đã vận hành";
  const step = (from: string, version: number, to: string) => ({
    beforeData: { state: from, version: version - 1 },
    afterData: { state: to, version, chairId: f.chair.id },
  });
  const expected = [
    { ...organizer, action: "COUNCIL_DRAFT_SAVED", reason: draftReason, afterData: { version: 1 } },
    { ...organizer, action: "COUNCIL_ASSIGN", ...step("DRAFT", 2, "DRAFT") },
    { ...organizer, action: "COUNCIL_SUBMIT", ...step("DRAFT", 3, "PENDING_APPROVAL") },
    {
      ...chair,
      action: "COUNCIL_RETURN",
      reason: returnReason,
      ...step("PENDING_APPROVAL", 4, "RETURNED"),
    },
    { ...organizer, action: "COUNCIL_DRAFT_SAVED", reason: draftReason, afterData: { version: 5 } },
    { ...organizer, action: "COUNCIL_SUBMIT", ...step("DRAFT", 6, "PENDING_APPROVAL") },
    { ...organizer, action: "COUNCIL_WITHDRAW", ...step("PENDING_APPROVAL", 7, "DRAFT") },
    { ...organizer, action: "COUNCIL_SUBMIT", ...step("DRAFT", 8, "PENDING_APPROVAL") },
    { ...chair, action: "COUNCIL_APPROVE", ...step("PENDING_APPROVAL", 9, "APPROVED") },
  ];
  expect(logs).toHaveLength(expected.length);
  expect(logs).toMatchObject(expected);

  const shown = (await (await f.readAs(f.headers)).json()) as { history: { action: string }[] };
  expect(shown.history.map((h) => h.action)).toEqual(expected.map((e) => e.action).reverse());
});

it("hides history and candidates from the chair and rolls back when the audit fails (T-336)", async () => {
  const f = await councilFixture();
  expect((await f.saveDraft(0)).status).toBe(200);
  expect((await f.act("ASSIGN", 1, f.headers, { chairId: f.chair.id })).status).toBe(200);
  expect((await f.act("SUBMIT", 2)).status).toBe(200);
  const chairView = await f.readAs(f.chairHeaders);
  expect(chairView.status).toBe(200);
  expect(await chairView.json()).toMatchObject({ history: [], candidates: [] });

  const before = await f.roundState();
  const failing = f.actWith({
    ...deps,
    audit: () => Promise.reject(new Error("audit unavailable")),
  });
  expect((await failing("WITHDRAW", 3)).status).toBe(500);
  expect(await f.roundState()).toEqual(before);
});

describe("council acceptance: access and races (T-340)", () => {
  const publish = (f: Awaited<ReturnType<typeof councilFixture>>) =>
    requestResultsPublish(prisma, {
      roundId: f.round.id,
      actorId: f.organizer.id,
      actorRole: "LEAD",
      publishAt: null,
      now,
    });

  /** Dự thảo đã trình ở phiên bản 3, đang chờ Trưởng BGK. */
  async function submittedFixture() {
    const f = await councilFixture();
    const steps = [
      await f.saveDraft(0),
      await f.act("ASSIGN", 1, f.headers, { chairId: f.chair.id }),
      await f.act("SUBMIT", 2),
    ];
    expect(steps.map((r) => r.status)).toEqual([200, 200, 200]);
    return f;
  }

  it("hides the draft from other units, plain judges and a replaced chair", async () => {
    const f = await submittedFixture();
    const other = await councilFixture();
    const plainJudge = await headersFor(f.judges[1]!);
    for (const headers of [other.headers, other.chairHeaders, plainJudge]) {
      await expectError(await f.readAs(headers), 404, "NOT_FOUND");
      for (const action of ["APPROVE", "WITHDRAW"])
        await expectError(await f.act(action, 3, headers), 404, "NOT_FOUND");
    }

    expect((await f.act("ASSIGN", 3, f.headers, { chairId: f.judges[1]!.id })).status).toBe(200);
    expect((await f.act("SUBMIT", 4)).status).toBe(200);
    await expectError(await f.act("APPROVE", 5, f.chairHeaders), 404, "NOT_FOUND");
    expect((await f.act("APPROVE", 5, plainJudge)).status).toBe(200);
  });

  it("lets exactly one of approve and withdraw win on the same version", async () => {
    const f = await submittedFixture();
    const [approved, withdrawn] = await Promise.all([
      f.act("APPROVE", 3, f.chairHeaders),
      f.act("WITHDRAW", 3),
    ]);
    expect([approved.status, withdrawn.status].sort()).toEqual([200, 409]);
    expect(await f.roundState()).toMatchObject({
      councilState: approved.status === 200 ? "APPROVED" : "DRAFT",
      councilVersion: 4,
    });
  });

  it("never publishes a draft that was withdrawn or edited at the same moment", async () => {
    for (const compete of ["WITHDRAW", "EDIT"]) {
      const f = await submittedFixture();
      expect((await f.act("APPROVE", 3, f.chairHeaders)).status).toBe(200);
      const [published, changed] = await Promise.allSettled([
        publish(f),
        compete === "EDIT" ? f.saveDraft(4) : f.act("WITHDRAW", 4),
      ]);
      if (changed.status === "rejected") throw changed.reason;
      const wasPublished = published.status === "fulfilled";
      expect(changed.value.status === 200).toBe(!wasPublished);
      const statuses = await prisma.competitionResult.findMany({
        where: { roundId: f.round.id },
        select: { status: true },
      });
      expect(new Set(statuses.map(({ status }) => status))).toEqual(
        new Set([wasPublished ? "PUBLISHED" : "STAGED"]),
      );
      if (!wasPublished) await expect(publish(f)).rejects.toMatchObject({ errorCode: "CONFLICT" });
    }
  });
});
