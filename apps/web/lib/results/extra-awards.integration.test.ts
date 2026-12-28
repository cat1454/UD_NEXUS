// Giải phụ trao sau khi công bố, trên PostgreSQL (API-230 đến API-232, API-19).
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { getPublicResultsEndpoint } from "./endpoints";
import {
  MAX_EXTRA_AWARDS_PER_ROUND,
  createExtraAwardEndpoint,
  deleteExtraAwardEndpoint,
  listExtraAwardsEndpoint,
} from "./extra-award-endpoints";
import {
  createCreateExtraAwardHandler,
  createDeleteExtraAwardHandler,
  createListExtraAwardsHandler,
} from "./extra-award-handlers";
import { createPublicResultsHandler } from "./public-handler";
import { teamResultsRoutes } from "./team-results-handlers";

const NOW = new Date("2026-12-15T12:00:00Z");
const URL_BASE = "http://localhost/api/v1/x";
type Headers = Record<string, string>;

let db: IsolatedTestDatabase;
const deps = { prisma: () => db.prisma, now: () => NOW };
const list = apiRoute(listExtraAwardsEndpoint, createListExtraAwardsHandler(deps));
const create = apiRoute(createExtraAwardEndpoint, createCreateExtraAwardHandler(deps));
const remove = apiRoute(deleteExtraAwardEndpoint, createDeleteExtraAwardHandler(deps));
const publicResults = apiRoute(getPublicResultsEndpoint, createPublicResultsHandler(deps));

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_extra_awards");
}, 120_000);
beforeEach(() => db.reset());
afterAll(async () => {
  await db?.drop();
});

async function signIn(user: { readonly id: string; readonly systemRole: string }) {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  await db.prisma.consentRecord.create({
    data: {
      userId: user.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: NOW,
    },
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

async function fixture() {
  const p = db.prisma;
  const factories = createTestFactories(p);
  const university = await factories.university();
  const unit = await factories.organizerUnit({ universityId: university.id });
  const [leadUser, collaboratorUser, outsiderUser, memberUser] = [
    await factories.user(),
    await factories.user(),
    await factories.user(),
    await factories.user(),
  ];
  await p.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: leadUser.id, addedById: leadUser.id, role: "LEAD" },
  });
  const competition = await p.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: "giai-phu",
      title: "Cuộc thi có giải phụ",
      template: "STARTUP_3_ROUNDS",
      status: "RESULTS_PUBLISHED",
      registrationDeadline: new Date("2026-11-01"),
      minTeamSize: 1,
      maxTeamSize: 4,
      createdById: leadUser.id,
    },
  });
  await p.competitionOrganizer.create({
    data: { competitionId: competition.id, userId: collaboratorUser.id, role: "COLLABORATOR" },
  });
  const round = await p.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Chung kết",
      opensAt: new Date("2026-11-02"),
      submissionDeadline: new Date("2026-11-09"),
      resultsPublishedAt: NOW,
    },
  });
  const result = async (name: string, outcome: string, isStaged = false) => {
    const team = await p.team.create({
      data: { competitionId: competition.id, name, source: "DIRECT" },
    });
    return p.competitionResult.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        teamId: team.id,
        outcome,
        ...(outcome === "AWARDED" && { awardTitle: "Giải Nhất", medal: "GOLD" }),
        ...(!isStaged && { status: "PUBLISHED", publishedAt: NOW }),
      },
    });
  };
  const winner = await result("Đội Nhất", "AWARDED");
  const eliminated = await result("Đội dừng bước", "ELIMINATED");
  const staged = await result("Đội dự thảo", "ELIMINATED", true);
  await p.teamMember.create({
    data: {
      teamId: eliminated.teamId,
      competitionId: competition.id,
      userId: memberUser.id,
      universityId: university.id,
      role: "LEADER",
      joinedAt: new Date("2026-11-01"),
    },
  });
  return {
    unit,
    competition,
    round,
    winner,
    eliminated,
    staged,
    memberId: memberUser.id,
    lead: await signIn(leadUser),
    collaborator: await signIn(collaboratorUser),
    outsider: await signIn(outsiderUser),
    member: await signIn(memberUser),
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

const grant = (f: Fixture, resultId: string, title: string, headers: Headers = f.lead) =>
  create(
    new Request(URL_BASE, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ resultId, title }),
    }),
    { params: Promise.resolve({ roundId: f.round.id }) },
  );
const read = (f: Fixture, headers: Headers) =>
  list(new Request(URL_BASE, { headers }), {
    params: Promise.resolve({ roundId: f.round.id }),
  });
const take = (f: Fixture, awardId: string, headers: Headers = f.lead) =>
  remove(new Request(URL_BASE, { method: "DELETE", headers }), {
    params: Promise.resolve({ roundId: f.round.id, awardId }),
  });
async function openPublic(f: Fixture) {
  const response = await publicResults(new Request(URL_BASE), {
    params: Promise.resolve({ slug: f.competition.slug }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    teams: { teamName: string }[];
    extraAwards: { title: string; teamName: string }[];
  };
}

describe("Giải phụ sau công bố", () => {
  it("một đội nhận nhiều giải; kết quả chính giữ nguyên, có nhật ký", async () => {
    const f = await fixture();
    const before = await db.prisma.competitionResult.findUniqueOrThrow({
      where: { id: f.winner.id },
    });

    expect((await grant(f, f.winner.id, "  Giải   Bình chọn ")).status).toBe(201);
    expect((await grant(f, f.winner.id, "Giải Ý tưởng xanh")).status).toBe(201);

    const { extraAwards } = await openPublic(f);
    expect(extraAwards.map(({ title, teamName }) => [title, teamName])).toEqual([
      ["Giải Bình chọn", "Đội Nhất"],
      ["Giải Ý tưởng xanh", "Đội Nhất"],
    ]);
    expect(
      await db.prisma.competitionResult.findUniqueOrThrow({ where: { id: f.winner.id } }),
    ).toEqual(before);
    expect(await db.prisma.auditLog.count({ where: { action: "EXTRA_AWARD_GRANTED" } })).toBe(2);
  });

  it("đội dừng bước nhận giải: trang công khai chỉ nêu giải phụ, đội thấy giải và nhận thông báo", async () => {
    const f = await fixture();
    expect((await grant(f, f.eliminated.id, "Đội được yêu thích nhất")).status).toBe(201);

    const body = await openPublic(f);
    expect(body.teams.map(({ teamName }) => teamName)).toEqual(["Đội Nhất"]);
    expect(body.extraAwards).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain("ELIMINATED");

    const team = await teamResultsRoutes(deps.prisma, deps.now).list(
      new Request(URL_BASE, { headers: f.member }),
      { params: Promise.resolve({ teamId: f.eliminated.teamId }) },
    );
    expect(await team.json()).toMatchObject([
      { outcome: "ELIMINATED", awardTitle: null, extraAwards: ["Đội được yêu thích nhất"] },
    ]);
    const events = await db.prisma.outboxEvent.findMany({
      where: { idempotencyKey: { startsWith: "notify:extra-award:" } },
    });
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({ recipientIds: [f.memberId] });
  });

  it("chỉ Chủ trì trao và gỡ; Cộng tác viên xem được, người ngoài thì không", async () => {
    const f = await fixture();
    expect((await grant(f, f.winner.id, "Giải A", f.collaborator)).status).toBe(403);
    expect((await grant(f, f.winner.id, "Giải A", f.outsider)).status).toBe(404);
    const { awardId } = (await (await grant(f, f.winner.id, "Giải A")).json()) as {
      awardId: string;
    };
    expect((await take(f, awardId, f.collaborator)).status).toBe(403);
    expect((await read(f, f.outsider)).status).toBe(404);

    const board: unknown = await (await read(f, f.collaborator)).json();
    expect(board).toMatchObject({
      items: [{ awardId, title: "Giải A", teamName: "Đội Nhất" }],
      teams: [{ teamName: "Đội dừng bước" }, { teamName: "Đội Nhất" }],
    });

    expect((await take(f, awardId)).status).toBe(204);
    expect((await take(f, awardId)).status).toBe(404);
    expect((await openPublic(f)).extraAwards).toEqual([]);
    expect(await db.prisma.auditLog.count({ where: { action: "EXTRA_AWARD_REMOVED" } })).toBe(1);
  });

  it("từ chối kết quả dự thảo, tên trùng, tên rỗng và vượt số giải mỗi vòng", async () => {
    const f = await fixture();
    expect((await grant(f, f.staged.id, "Giải A")).status).toBe(409);
    expect((await grant(f, f.winner.id, "   ")).status).toBe(400);
    expect((await grant(f, f.winner.id, "x".repeat(101))).status).toBe(400);
    expect((await grant(f, f.winner.id, "Giải Bình Chọn")).status).toBe(201);
    expect((await grant(f, f.winner.id, "giải bình chọn")).status).toBe(409);

    await db.prisma.extraAward.createMany({
      data: Array.from({ length: MAX_EXTRA_AWARDS_PER_ROUND - 1 }, (_, index) => ({
        resultId: f.winner.id,
        title: `Giải ${index}`,
      })),
    });
    expect((await grant(f, f.eliminated.id, "Giải cuối")).status).toBe(409);
  });

  it("đơn vị bị tạm ngưng hoặc cuộc thi đã lưu trữ thì không đổi được", async () => {
    const f = await fixture();
    await db.prisma.competition.update({
      where: { id: f.competition.id },
      data: { status: "ARCHIVED" },
    });
    expect((await grant(f, f.winner.id, "Giải A")).status).toBe(409);
    await db.prisma.competition.update({
      where: { id: f.competition.id },
      data: { status: "RESULTS_PUBLISHED" },
    });
    await db.prisma.organizerUnit.update({
      where: { id: f.unit.id },
      data: { suspendedAt: NOW, suspendedReason: "Kiểm tra" },
    });
    expect((await grant(f, f.winner.id, "Giải A")).status).toBe(403);
    expect(await db.prisma.extraAward.count()).toBe(0);
  });
});
