import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import { z } from "zod";

import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken, SESSION_COOKIE, CSRF_HEADER } from "@/lib/auth/session";
import {
  createOrganizerCompetitionEndpoint,
  listOrganizerCompetitionsEndpoint,
  updateOrganizerCompetitionEndpoint,
} from "./endpoints";
import {
  createCreateOrganizerCompetitionHandler,
  createListOrganizerCompetitionsHandler,
  createUpdateOrganizerCompetitionHandler,
} from "./handlers";

const now = new Date("2026-12-17T12:00:00.000Z");
let db: IsolatedTestDatabase;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t059");
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => db?.drop());

const baseBody = {
  template: "HACKATHON_48H",
  title: "UD Hackathon 2027",
  slug: "ud-hackathon-2027",
  field: "AI & Data",
  registrationDeadline: "2027-01-01T12:00:00.000Z",
  teamSizeMin: 2,
  teamSizeMax: 5,
  minUniversities: 2,
  rounds: [
    {
      name: "Vòng 1",
      opensAt: "2027-01-02T12:00:00.000Z",
      deadlineAt: "2027-01-03T12:00:00.000Z",
      judgingDeadlineAt: "2027-01-04T12:00:00.000Z",
    },
    {
      name: "Vòng 2",
      opensAt: "2027-01-05T12:00:00.000Z",
      deadlineAt: "2027-01-06T12:00:00.000Z",
      judgingDeadlineAt: null,
    },
  ],
  rubric: [
    { name: "Tác động", description: "Tác động xã hội", priority: 1 },
    { name: "Khả thi", description: null, priority: 2 },
    { name: "Sáng tạo", description: "", priority: 3 },
  ],
  dropPrompt: "Tìm đồng đội để xây dựng sản phẩm.",
  dropQuestions: ["Bạn có thế mạnh gì?"],
  dropSchedule: [{ startsAt: "2027-01-02T13:00:00.000Z" }],
};

function routes() {
  const deps = { prisma: () => db.prisma, now: () => now };
  return {
    post: apiRoute(
      createOrganizerCompetitionEndpoint,
      createCreateOrganizerCompetitionHandler(deps),
    ),
    get: apiRoute(listOrganizerCompetitionsEndpoint, createListOrganizerCompetitionsHandler(deps)),
    patch: apiRoute(
      updateOrganizerCompetitionEndpoint,
      createUpdateOrganizerCompetitionHandler(deps),
    ),
  };
}

function request(method: string, headers: Record<string, string>, body?: unknown, query = "") {
  return new Request(`http://localhost/api/v1/organizer/competitions${query}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function patchRequest(competitionId: string, headers: Record<string, string>, body: unknown) {
  return new Request(`http://localhost/api/v1/organizer/competitions/${competitionId}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(body),
  });
}

const competitionContext = (competitionId: string) => ({
  params: Promise.resolve({ competitionId }),
});

async function fixture(status = "APPROVED", role = "LEAD") {
  const factories = createTestFactories(db.prisma);
  const user = await factories.user();
  const university = await factories.university();
  const unit = await factories.organizerUnit({
    universityId: university.id,
    contactUserId: user.id,
    status,
  });
  await db.prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: user.id, role },
  });
  await db.prisma.consentRecord.create({
    data: {
      userId: user.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now,
  });
  const headers = {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
  return { factories, user, unit, headers, body: { ...baseBody, unitId: unit.id } };
}

describe("API-83 POST /api/v1/organizer/competitions on PostgreSQL", () => {
  it.each(["LEAD", "COLLABORATOR"])(
    "creates DRAFT, rounds, rubric, and paired schedules for %s",
    async (role) => {
      const f = await fixture("APPROVED", role);
      const response = await routes().post(request("POST", f.headers, f.body));
      expect(response.status).toBe(201);
      const result = z
        .object({
          id: z.uuid(),
          slug: z.string(),
          template: z.string(),
          status: z.literal("DRAFT"),
        })
        .parse(await response.json());
      expect(result).toMatchObject({
        slug: f.body.slug,
        status: "DRAFT",
        template: f.body.template,
      });
      expect(await db.prisma.round.count({ where: { competitionId: result.id } })).toBe(2);
      expect(await db.prisma.rubricCriterion.count({ where: { competitionId: result.id } })).toBe(
        3,
      );
      expect(
        await db.prisma.dropSession.findMany({
          where: { competitionId: result.id },
          orderBy: { batch: "asc" },
        }),
      ).toMatchObject([
        {
          batch: 0,
          status: "SCHEDULED",
          isTrial: false,
          startsAt: new Date(f.body.dropSchedule[0]!.startsAt),
        },
        {
          batch: 1,
          status: "SCHEDULED",
          isTrial: false,
          startsAt: new Date(new Date(f.body.dropSchedule[0]!.startsAt).getTime() + 5 * 60_000),
        },
      ]);
    },
  );

  it("rejects a 20:05 main slot without persisting any data", async () => {
    const f = await fixture();
    const res = await routes().post(
      request("POST", f.headers, {
        ...f.body,
        dropSchedule: [{ startsAt: "2027-01-02T20:05:00+07:00" }],
      }),
    );
    expect(res.status).toBe(400);
    expect(await db.prisma.competition.count({ where: { organizerUnitId: f.unit.id } })).toBe(0);
    expect(await db.prisma.dropSession.count()).toBe(0);
  });

  it("rejects an unapproved unit and a revoked member", async () => {
    const pending = await fixture("PENDING");
    expect((await routes().post(request("POST", pending.headers, pending.body))).status).toBe(403);
    expect(await db.prisma.competition.count()).toBe(0);

    const revoked = await fixture();
    await db.prisma.organizerMember.update({
      where: {
        organizerUnitId_userId: { organizerUnitId: revoked.unit.id, userId: revoked.user.id },
      },
      data: { revokedAt: now },
    });
    expect(
      (await routes().post(request("POST", revoked.headers, { ...revoked.body, slug: "revoked" })))
        .status,
    ).toBe(404);
  });

  it("serializes a slug race and rolls back the entire create on a database failure", async () => {
    const f = await fixture();
    const post = (slug: string) => routes().post(request("POST", f.headers, { ...f.body, slug }));
    const responses = await Promise.all([post("same-slug"), post("same-slug")]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await db.prisma.competition.count({ where: { slug: "same-slug" } })).toBe(1);

    await db.prisma.$executeRawUnsafe(
      `ALTER TABLE rounds ADD CONSTRAINT t059_rollback_test CHECK (name <> 'ROLLBACK_SENTINEL')`,
    );
    try {
      const failed = await routes().post(
        request("POST", f.headers, {
          ...f.body,
          slug: "rollback-slug",
          rounds: [{ ...f.body.rounds[0]!, name: "ROLLBACK_SENTINEL" }],
        }),
      );
      expect(failed.status).toBe(500);
      expect(await db.prisma.competition.count({ where: { slug: "rollback-slug" } })).toBe(0);
      expect(await db.prisma.dropSession.count()).toBe(2);
    } finally {
      await db.prisma.$executeRawUnsafe("ALTER TABLE rounds DROP CONSTRAINT t059_rollback_test");
    }
  });

  it("rechecks unit approval after a concurrent reviewer holds the unit lock", async () => {
    const f = await fixture();
    let signalLocked!: () => void;
    let release!: () => void;
    const locked = new Promise<void>((resolve) => {
      signalLocked = resolve;
    });
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reviewer = db.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizer_units WHERE id = ${f.unit.id}::uuid FOR UPDATE`;
      await tx.organizerUnit.update({ where: { id: f.unit.id }, data: { status: "PENDING" } });
      signalLocked();
      await released;
    });
    await locked;
    const pendingCreate = routes().post(
      request("POST", f.headers, { ...f.body, slug: "approval-race" }),
    );
    release();
    await reviewer;
    expect((await pendingCreate).status).toBe(403);
    expect(await db.prisma.competition.count({ where: { slug: "approval-race" } })).toBe(0);
  });
});

describe("API-82 GET /api/v1/organizer/competitions on PostgreSQL", () => {
  it("returns scoped DRAFT rows and pagination metadata", async () => {
    const f = await fixture();
    const created = await routes().post(request("POST", f.headers, f.body));
    expect(created.status).toBe(201);
    const listed = await routes().get(
      request("GET", f.headers, undefined, `?unitId=${f.unit.id}&page=1&size=10`),
    );
    expect(listed.status).toBe(200);
    expect(await listed.json()).toMatchObject({
      data: [{ slug: f.body.slug, status: "DRAFT" }],
      meta: { page: 1, size: 10, total: 1, totalPages: 1 },
    });
  });
});

describe("API-84 PATCH /api/v1/organizer/competitions/{competitionId} on PostgreSQL", () => {
  async function createdCompetition() {
    const f = await fixture();
    const created = await routes().post(request("POST", f.headers, f.body));
    expect(created.status).toBe(201);
    const result = z.object({ id: z.uuid() }).parse(await created.json());
    return { ...f, competitionId: result.id };
  }

  it("updates collections and repeats the same schedule without changing IDs", async () => {
    const f = await createdCompetition();
    const before = await db.prisma.dropSession.findMany({
      where: { competitionId: f.competitionId },
      orderBy: { batch: "asc" },
    });
    const rounds = await db.prisma.round.findMany({
      where: { competitionId: f.competitionId },
      orderBy: { seq: "asc" },
    });
    const payload = {
      rounds: [
        ...f.body.rounds,
        {
          name: "Vòng 3",
          opensAt: "2027-01-07T12:00:00Z",
          deadlineAt: "2027-01-08T12:00:00Z",
          judgingDeadlineAt: null,
        },
      ],
      rubric: f.body.rubric,
      dropQuestions: ["Câu mới"],
      dropSchedule: f.body.dropSchedule,
    };
    for (let i = 0; i < 2; i++) {
      const response = await routes().patch(
        patchRequest(f.competitionId, f.headers, payload),
        competitionContext(f.competitionId),
      );
      expect(response.status).toBe(200);
    }
    const after = await db.prisma.dropSession.findMany({
      where: { competitionId: f.competitionId },
      orderBy: { batch: "asc" },
    });
    expect(after.map((x) => x.id)).toEqual(before.map((x) => x.id));
    const updated = await db.prisma.round.findMany({
      where: { competitionId: f.competitionId },
      orderBy: { seq: "asc" },
    });
    expect(updated).toHaveLength(3);
    expect(updated.slice(0, 2).map((x) => x.id)).toEqual(rounds.map((x) => x.id));
    expect(
      (await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } }))
        .dropPromptQuestions,
    ).toEqual(["Câu mới"]);
  });

  it("rolls back collection changes when an opened session would be removed", async () => {
    const f = await createdCompetition();
    await db.prisma.dropSession.updateMany({
      where: { competitionId: f.competitionId, batch: 0 },
      data: { status: "COLLECTING" },
    });
    const response = await routes().patch(
      patchRequest(f.competitionId, f.headers, {
        title: "Không lưu",
        dropQuestions: ["Không lưu"],
        dropSchedule: [],
      }),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(409);
    const competition = await db.prisma.competition.findUniqueOrThrow({
      where: { id: f.competitionId },
    });
    expect(competition.title).toBe(f.body.title);
    expect(competition.dropPromptQuestions).toEqual(f.body.dropQuestions);
    expect(await db.prisma.dropSession.count({ where: { competitionId: f.competitionId } })).toBe(
      2,
    );
  });

  it("updates both scheduled snapshots without modifying trial or opened sessions", async () => {
    const f = await createdCompetition();
    const trial = await db.prisma.dropSession.create({
      data: {
        competitionId: f.competitionId,
        startsAt: new Date("2027-01-03T13:00:00Z"),
        isTrial: true,
        status: "COLLECTING",
        promptSnapshot: "trial",
      },
    });
    const response = await routes().patch(
      patchRequest(f.competitionId, f.headers, { dropPrompt: "Đề mới" }),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(200);
    const sessions = await db.prisma.dropSession.findMany({
      where: { competitionId: f.competitionId, isTrial: false },
    });
    expect(sessions.map((x) => x.promptSnapshot)).toEqual(["Đề mới", "Đề mới"]);
    expect(
      (await db.prisma.dropSession.findUniqueOrThrow({ where: { id: trial.id } })).promptSnapshot,
    ).toBe("trial");
  });

  it("partially updates DRAFT scalar fields, preserves omitted fields, and clears nullable field", async () => {
    const f = await createdCompetition();
    const response = await routes().patch(
      patchRequest(f.competitionId, f.headers, {
        title: "Renamed Hackathon",
        slug: "RENAMED-HACKATHON",
        field: null,
        teamSizeMax: 6,
        dropPrompt: "Updated prompt",
      }),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: f.competitionId,
      title: "Renamed Hackathon",
      slug: "renamed-hackathon",
      status: "DRAFT",
    });
    const row = await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } });
    expect(row).toMatchObject({
      field: null,
      maxTeamSize: 6,
      minTeamSize: 2,
      minUniversities: 2,
      registrationDeadline: new Date(f.body.registrationDeadline),
      dropPrompt: "Updated prompt",
      dropPromptQuestions: f.body.dropQuestions,
    });
  });

  it("rejects edits outside the confirmed DRAFT scalar scope", async () => {
    const f = await createdCompetition();
    await db.prisma.competition.update({
      where: { id: f.competitionId },
      data: { status: "PUBLISHED" },
    });
    const response = await routes().patch(
      patchRequest(f.competitionId, f.headers, { title: "Changed after publish" }),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(409);
    expect(
      await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } }),
    ).toMatchObject({
      title: f.body.title,
      status: "PUBLISHED",
    });
  });

  it("validates team constraints against the stored values before writing", async () => {
    const f = await createdCompetition();
    const response = await routes().patch(
      patchRequest(f.competitionId, f.headers, { teamSizeMax: 1 }),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(400);
    expect(
      await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } }),
    ).toMatchObject({
      maxTeamSize: 5,
      minTeamSize: 2,
    });
  });

  it("maps a slug collision to CONFLICT and rolls back the whole scalar update", async () => {
    const f = await createdCompetition();
    const other = await f.factories.user();
    const otherUnit = await f.factories.organizerUnit({
      contactUserId: other.id,
      status: "APPROVED",
    });
    await db.prisma.organizerMember.create({
      data: { organizerUnitId: otherUnit.id, userId: other.id, role: "LEAD" },
    });
    await f.factories.competition({
      organizerUnitId: otherUnit.id,
      createdById: other.id,
      slug: "taken-slug",
    });
    const conflict = await routes().patch(
      patchRequest(f.competitionId, f.headers, { slug: "taken-slug" }),
      competitionContext(f.competitionId),
    );
    expect(conflict.status).toBe(409);

    await db.prisma.$executeRawUnsafe(
      `ALTER TABLE competitions ADD CONSTRAINT t059_scalar_rollback CHECK (title <> 'ROLLBACK_SENTINEL')`,
    );
    try {
      const response = await routes().patch(
        patchRequest(f.competitionId, f.headers, {
          title: "ROLLBACK_SENTINEL",
          template: "DIGITAL_TRANSFORMATION",
        }),
        competitionContext(f.competitionId),
      );
      expect(response.status).toBe(500);
      expect(
        await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } }),
      ).toMatchObject({
        title: f.body.title,
        template: f.body.template,
      });
    } finally {
      await db.prisma.$executeRawUnsafe(
        "ALTER TABLE competitions DROP CONSTRAINT t059_scalar_rollback",
      );
    }
  });

  it("rechecks current membership and returns 404 after revocation", async () => {
    const f = await createdCompetition();
    await db.prisma.organizerMember.update({
      where: { organizerUnitId_userId: { organizerUnitId: f.unit.id, userId: f.user.id } },
      data: { revokedAt: now },
    });
    const response = await routes().patch(
      patchRequest(f.competitionId, f.headers, { title: "Must not persist" }),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(404);
    expect(
      await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } }),
    ).toMatchObject({
      title: f.body.title,
    });
  });
});
