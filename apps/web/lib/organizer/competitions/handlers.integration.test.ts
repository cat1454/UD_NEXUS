import { ACTIVE_PDF, ENCRYPTED_PDF, SAFE_PDF } from "@/lib/uploads/pdf-fixtures";
import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { apiRoute } from "@/lib/api/route";
import {
  getCompetitionAppearanceAssetEndpoint,
  getCompetitionBannerEndpoint,
} from "@/lib/competitions/endpoints";
import {
  createGetCompetitionAppearanceAssetHandler,
  createGetCompetitionBannerHandler,
} from "@/lib/competitions/handlers";
import {
  deleteCompetitionAppearanceAssetEndpoint,
  updateCompetitionAppearanceEndpoint,
  uploadCompetitionAppearanceAssetEndpoint,
} from "./appearance-endpoints";
import {
  createDeleteCompetitionAppearanceAssetHandler,
  createUpdateCompetitionAppearanceHandler,
  createUploadCompetitionAppearanceAssetHandler,
} from "./appearance-handlers";
import {
  createUploadOrganizerCompetitionBannerHandler,
  createDeleteOrganizerCompetitionBannerHandler,
} from "./banner-handlers";
import { createSession, deriveCsrfToken, SESSION_COOKIE, CSRF_HEADER } from "@/lib/auth/session";
import {
  archiveOrganizerCompetitionEndpoint,
  createOrganizerCompetitionEndpoint,
  deleteOrganizerCompetitionEndpoint,
  uploadOrganizerCompetitionBannerEndpoint,
  deleteOrganizerCompetitionBannerEndpoint,
  getOrganizerCompetitionEndpoint,
  listOrganizerCompetitionsEndpoint,
  publishOrganizerCompetitionEndpoint,
  uploadOrganizerCompetitionRulesFileEndpoint,
  updateOrganizerCompetitionEndpoint,
} from "./endpoints";
import {
  deleteOrganizerRoundEndpoint,
  updateOrganizerRoundStatusEndpoint,
} from "../rounds/endpoints";
import {
  createCreateOrganizerCompetitionHandler,
  createArchiveOrganizerCompetitionHandler,
  createDeleteOrganizerCompetitionHandler,
  createGetOrganizerCompetitionHandler,
  createListOrganizerCompetitionsHandler,
  createPublishOrganizerCompetitionHandler,
  createUpdateOrganizerCompetitionHandler,
} from "./handlers";
import {
  createDeleteOrganizerRoundHandler,
  createUpdateOrganizerRoundStatusHandler,
} from "../rounds/handlers";
import { createUploadOrganizerCompetitionRulesFileHandler } from "./rules-file-handlers";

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
    detail: apiRoute(getOrganizerCompetitionEndpoint, createGetOrganizerCompetitionHandler(deps)),
    get: apiRoute(listOrganizerCompetitionsEndpoint, createListOrganizerCompetitionsHandler(deps)),
    patch: apiRoute(
      updateOrganizerCompetitionEndpoint,
      createUpdateOrganizerCompetitionHandler(deps),
    ),
    publish: apiRoute(
      publishOrganizerCompetitionEndpoint,
      createPublishOrganizerCompetitionHandler(deps),
    ),
    archive: apiRoute(
      archiveOrganizerCompetitionEndpoint,
      createArchiveOrganizerCompetitionHandler(deps),
    ),
    delete: apiRoute(
      deleteOrganizerCompetitionEndpoint,
      createDeleteOrganizerCompetitionHandler(deps),
    ),
    deleteRound: apiRoute(deleteOrganizerRoundEndpoint, createDeleteOrganizerRoundHandler(deps)),
    updateRoundStatus: apiRoute(
      updateOrganizerRoundStatusEndpoint,
      createUpdateOrganizerRoundStatusHandler(deps),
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

function competitionRequest(
  method: string,
  competitionId: string,
  headers: Record<string, string>,
) {
  return new Request(`http://localhost/api/v1/organizer/competitions/${competitionId}`, {
    method,
    headers,
  });
}

function deleteRoundRequest(roundId: string, headers: Record<string, string>) {
  return new Request(`http://localhost/api/v1/organizer/rounds/${roundId}`, {
    method: "DELETE",
    headers,
  });
}

const competitionContext = (competitionId: string) => ({
  params: Promise.resolve({ competitionId }),
});

async function fixture(status = "APPROVED", role = "LEAD", slug = baseBody.slug) {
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
  return { factories, user, unit, headers, body: { ...baseBody, slug, unitId: unit.id } };
}

async function addRulesFile(competitionId: string) {
  await db.prisma.competition.update({
    where: { id: competitionId },
    data: { rulesFileKey: `competitions/${competitionId}/rules.pdf` },
  });
}

describe("API-83 POST /api/v1/organizer/competitions on PostgreSQL", () => {
  it("forbids a COLLABORATOR from creating a competition", async () => {
    const f = await fixture("APPROVED", "COLLABORATOR");
    expect((await routes().post(request("POST", f.headers, f.body))).status).toBe(403);
    expect(await db.prisma.competition.count()).toBe(0);
  });

  it("creates DRAFT, rounds, rubric, and paired schedules for LEAD", async () => {
    const f = await fixture("APPROVED", "LEAD");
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
    expect(await db.prisma.rubricCriterion.count({ where: { competitionId: result.id } })).toBe(3);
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
  });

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
  async function createdCompetition(slug = baseBody.slug) {
    const f = await fixture("APPROVED", "LEAD", slug);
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
    const rubric = await db.prisma.rubricCriterion.findMany({
      where: { competitionId: f.competitionId },
      orderBy: { tieBreakPriority: "asc" },
    });
    const payload = {
      rounds: [
        ...f.body.rounds.map((round, index) => ({ ...round, id: rounds[index]!.id })),
        {
          name: "Vòng 3",
          opensAt: "2027-01-07T12:00:00Z",
          deadlineAt: "2027-01-08T12:00:00Z",
          judgingDeadlineAt: null,
        },
      ],
      rubric: f.body.rubric.map((criterion, index) => ({
        ...criterion,
        id: rubric[index]!.id,
      })),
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

  it("lưu, sửa và xóa email liên hệ; sai định dạng nhận 400 và giữ giá trị cũ (T-440)", async () => {
    const f = await fixture();
    const body = { ...f.body, contactEmail: " btc@udn.vn " };
    const created = await routes().post(request("POST", f.headers, body));
    expect(created.status).toBe(201);
    const { id } = z.object({ id: z.uuid() }).parse(await created.json());
    const patch = async (contactEmail: string | null) =>
      (await routes().patch(patchRequest(id, f.headers, { contactEmail }), competitionContext(id)))
        .status;
    const readContactEmail = async () => {
      const detail = await routes().detail(
        competitionRequest("GET", id, f.headers),
        competitionContext(id),
      );
      return ((await detail.json()) as { contactEmail: string | null }).contactEmail;
    };

    expect(await readContactEmail()).toBe("btc@udn.vn");
    expect(await patch("khong-phai-email")).toBe(400);
    expect(await readContactEmail()).toBe("btc@udn.vn");
    expect(await patch("lien-he@dut.udn.vn")).toBe(200);
    expect(await readContactEmail()).toBe("lien-he@dut.udn.vn");
    expect(await patch(null)).toBe(200);
    expect(await readContactEmail()).toBeNull();
  });

  it("API-164 returns editable DRAFT detail and collection IDs only to active unit members", async () => {
    const f = await createdCompetition();
    const detail = await routes().detail(
      competitionRequest("GET", f.competitionId, f.headers),
      competitionContext(f.competitionId),
    );
    expect(detail.status).toBe(200);
    const result = z
      .object({
        id: z.uuid(),
        status: z.string(),
        teamSizeMin: z.number(),
        dropQuestions: z.array(z.string()),
        rounds: z.array(z.object({ id: z.uuid(), seq: z.number() }).passthrough()),
        rubric: z.array(z.object({ id: z.uuid(), priority: z.number() }).passthrough()),
        dropSchedule: z.array(z.object({ id: z.uuid() }).passthrough()),
      })
      .passthrough()
      .parse(await detail.json());
    expect(result).toMatchObject({
      id: f.competitionId,
      status: "DRAFT",
      teamSizeMin: f.body.teamSizeMin,
      dropQuestions: f.body.dropQuestions,
    });
    expect(result.rounds).toHaveLength(2);
    expect(result.rounds[0]?.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(result.rounds[0]?.seq).toBe(1);
    expect(result.rubric).toHaveLength(3);
    expect(result.rubric[0]?.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(result.rubric[0]?.priority).toBe(1);
    expect(result.dropSchedule).toHaveLength(2);

    const outsider = await fixture();
    const hidden = await routes().detail(
      competitionRequest("GET", f.competitionId, outsider.headers),
      competitionContext(f.competitionId),
    );
    expect(hidden.status).toBe(404);
  });

  it("API-85 publishes only a valid DRAFT and keeps scheduled sessions for the Worker", async () => {
    const f = await createdCompetition();
    await addRulesFile(f.competitionId);
    const response = await routes().publish(
      competitionRequest("POST", f.competitionId, f.headers),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: f.competitionId, status: "PUBLISHED" });
    expect(
      await db.prisma.dropSession.count({
        where: { competitionId: f.competitionId, isTrial: false, status: "SCHEDULED" },
      }),
    ).toBe(2);
    // Đơn vị chưa có cấp trên thì không báo ai.
    const noticeWhere = { eventType: "NOTIFY", aggregateId: f.competitionId };
    expect(await db.prisma.outboxEvent.count({ where: noticeWhere })).toBe(0);
    const retry = await routes().publish(
      competitionRequest("POST", f.competitionId, f.headers),
      competitionContext(f.competitionId),
    );
    expect(retry.status).toBe(409);
  });

  it("API-84 từ chối phiên ghép đội từ hạn nộp bài vòng 1 trở đi", async () => {
    const late = [{ startsAt: "2027-01-03T13:00:00.000Z" }];
    const f = await createdCompetition();
    const patched = await routes().patch(
      patchRequest(f.competitionId, f.headers, { dropSchedule: late }),
      competitionContext(f.competitionId),
    );
    expect(patched.status).toBe(400);
    expect(await patched.json()).toMatchObject({
      message: "Phiên ghép đội phải diễn ra trước hạn nộp bài của vòng 1.",
    });
    const created = await routes().post(
      request("POST", f.headers, { ...f.body, slug: "phien-muon", dropSchedule: late }),
    );
    expect(created.status).toBe(400);
  });

  it("API-84 sau phát hành chỉ dời được phiên chưa ai đăng ký, kèm lý do", async () => {
    const f = await createdCompetition();
    await addRulesFile(f.competitionId);
    const context = competitionContext(f.competitionId);
    const publish = competitionRequest("POST", f.competitionId, f.headers);
    expect((await routes().publish(publish, context)).status).toBe(200);
    const patch = async (body: unknown) =>
      (await routes().patch(patchRequest(f.competitionId, f.headers, body), context)).status;
    const moved = [{ startsAt: "2027-01-01T13:00:00.000Z" }];

    expect(await patch({ title: "Tên khác", reason: "Đổi tên" })).toBe(409);
    expect(await patch({ dropSchedule: moved })).toBe(400);
    expect(await patch({ dropSchedule: [], reason: "Bỏ phiên" })).toBe(409);
    expect(await patch({ dropSchedule: moved, reason: "Trùng lịch thi" })).toBe(200);
    const sessions = await db.prisma.dropSession.findMany({
      where: { competitionId: f.competitionId },
      orderBy: { batch: "asc" },
    });
    expect(sessions.map(({ startsAt }) => startsAt.toISOString())).toEqual([
      "2027-01-01T13:00:00.000Z",
      "2027-01-01T13:05:00.000Z",
    ]);
    expect(
      await db.prisma.auditLog.count({
        where: { targetId: f.competitionId, reason: "Trùng lịch thi" },
      }),
    ).toBe(1);

    await db.prisma.dropRegistration.create({
      data: {
        sessionId: sessions[0]!.id,
        userId: f.user.id,
        kind: "INDIVIDUAL",
        universityId: f.unit.universityId!,
        statement: "Ý tưởng",
        primaryAxis: "TECH_DATA",
      },
    });
    expect(await patch({ dropSchedule: f.body.dropSchedule, reason: "Dời lại" })).toBe(409);
  });

  it("API-85 nêu rõ mục còn thiếu khi bản nháp chưa đủ điều kiện phát hành", async () => {
    const f = await createdCompetition();
    await db.prisma.dropSession.deleteMany({ where: { competitionId: f.competitionId } });
    // Chưa tải thể lệ và không còn phiên nào: cả hai mục phải được nêu.
    const response = await routes().publish(
      competitionRequest("POST", f.competitionId, f.headers),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      errorCode: "CONFLICT",
      message: "Cuộc thi chưa đủ điều kiện phát hành.",
      hint: "Còn thiếu: ít nhất một Phiên ghép đội chính trước hạn nộp bài vòng 1; tệp PDF thể lệ.",
      details: {
        missing: ["ít nhất một Phiên ghép đội chính trước hạn nộp bài vòng 1", "tệp PDF thể lệ"],
      },
    });
    const kept = await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } });
    expect(kept.status).toBe("DRAFT");
  });

  it("API-85 báo Chủ trì của đơn vị quản lý trực tiếp khi phát hành", async () => {
    const f = await createdCompetition();
    const factories = createTestFactories(db.prisma);
    const [lead, collaborator, topLead] = [
      await factories.user(),
      await factories.user(),
      await factories.user(),
    ];
    const top = await factories.organizerUnit({ status: "APPROVED", unitType: "YOUTH_UNION" });
    const parent = await factories.organizerUnit({ status: "APPROVED", unitType: "YOUTH_UNION" });
    await db.prisma.organizerMember.createMany({
      data: [
        { organizerUnitId: parent.id, userId: lead.id, role: "LEAD" },
        { organizerUnitId: parent.id, userId: collaborator.id, role: "COLLABORATOR" },
        { organizerUnitId: top.id, userId: topLead.id, role: "LEAD" },
      ],
    });
    const { organizerUnitId } = await db.prisma.competition.findUniqueOrThrow({
      where: { id: f.competitionId },
    });
    await db.prisma.organizerUnit.update({ where: { id: parent.id }, data: { parentId: top.id } });
    await db.prisma.organizerUnit.update({
      where: { id: organizerUnitId },
      data: { parentId: parent.id },
    });

    await addRulesFile(f.competitionId);
    const response = await routes().publish(
      competitionRequest("POST", f.competitionId, f.headers),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(200);
    const events = await db.prisma.outboxEvent.findMany({
      where: { eventType: "NOTIFY", aggregateId: f.competitionId },
    });
    expect(events.map(({ payload }) => payload)).toMatchObject([
      { type: "CHILD_COMPETITION_PUBLISHED", recipientIds: [lead.id] },
    ]);
  });

  it("API-85 archives only RESULTS_PUBLISHED and deletes an empty DRAFT atomically", async () => {
    const archived = await createdCompetition();
    await db.prisma.competition.update({
      where: { id: archived.competitionId },
      data: { status: "RESULTS_PUBLISHED" },
    });
    await db.prisma.dropSession.updateMany({
      where: { competitionId: archived.competitionId, isTrial: false },
      data: { status: "CLOSED" },
    });
    const archiveResponse = await routes().archive(
      competitionRequest("POST", archived.competitionId, archived.headers),
      competitionContext(archived.competitionId),
    );
    expect(archiveResponse.status).toBe(200);
    expect(await archiveResponse.json()).toMatchObject({ status: "ARCHIVED" });
    expect(await db.prisma.round.count({ where: { competitionId: archived.competitionId } })).toBe(
      2,
    );

    const removable = await createdCompetition("ud-hackathon-removable");
    const deleteResponse = await routes().delete(
      competitionRequest("DELETE", removable.competitionId, removable.headers),
      competitionContext(removable.competitionId),
    );
    expect(deleteResponse.status).toBe(204);
    expect(
      await db.prisma.competition.findUnique({ where: { id: removable.competitionId } }),
    ).toBeNull();
    expect(
      await db.prisma.dropSession.count({ where: { competitionId: removable.competitionId } }),
    ).toBe(0);
  });

  it("API-85 deletes every file only after the DRAFT row commits deletion", async () => {
    const f = await createdCompetition();
    const objectKey = "competitions/private/rules/test.pdf";
    const bannerKey = "competitions/private/banner/test.png";
    const logoFileKey = "competitions/private/logo/test.png";
    const prizeImageFileKey = "competitions/private/prize-image/test.png";
    const resultsBackgroundFileKey = "competitions/private/results-background/test.jpg";
    await db.prisma.competition.update({
      where: { id: f.competitionId },
      data: {
        rulesFileKey: objectKey,
        bannerFileKey: bannerKey,
        logoFileKey,
        prizeImageFileKey,
        resultsBackgroundFileKey,
      },
    });
    const removed: string[] = [];
    const deleteWithStorage = apiRoute(
      deleteOrganizerCompetitionEndpoint,
      createDeleteOrganizerCompetitionHandler({
        prisma: () => db.prisma,
        now: () => now,
        deleteObject: async (key) => {
          const row = await db.prisma.competition.findUnique({ where: { id: f.competitionId } });
          if (!row) removed.push(key);
        },
      }),
    );

    const response = await deleteWithStorage(
      competitionRequest("DELETE", f.competitionId, f.headers),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(204);
    expect(removed.sort()).toEqual([
      bannerKey,
      logoFileKey,
      prizeImageFileKey,
      resultsBackgroundFileKey,
      objectKey,
    ]);
  });

  it("API-179/180/181 restrict draft reads and replace and remove published banners", async () => {
    const f = await createdCompetition();
    const files = new Map<string, Uint8Array>();
    const deps = {
      prisma: () => db.prisma,
      now: () => now,
      putObject: (key: string, bytes: Uint8Array) => {
        files.set(key, bytes);
        return Promise.resolve();
      },
      deleteObject: (key: string) => {
        files.delete(key);
        return Promise.resolve();
      },
      readRulesFile: (key: string) => Promise.resolve(files.get(key) ?? null),
    };
    const upload = apiRoute(
      uploadOrganizerCompetitionBannerEndpoint,
      createUploadOrganizerCompetitionBannerHandler(deps),
    );
    const remove = apiRoute(
      deleteOrganizerCompetitionBannerEndpoint,
      createDeleteOrganizerCompetitionBannerHandler(deps),
    );
    const read = apiRoute(getCompetitionBannerEndpoint, createGetCompetitionBannerHandler(deps));
    const url = "http://localhost/api/v1/organizer/competitions/" + f.competitionId + "/banner";
    const context = competitionContext(f.competitionId);
    const get = (headers?: HeadersInit) =>
      read(
        new Request("http://localhost/api/v1/competitions/" + f.body.slug + "/banner", { headers }),
        { params: Promise.resolve({ slug: f.body.slug }) },
      );
    const put = (suffix: number) => {
      const headers = new Headers(f.headers);
      headers.delete("content-type");
      const form = new FormData();
      form.set(
        "file",
        new File([new Uint8Array([255, 216, 255, suffix])], "cover.jpg", { type: "image/jpeg" }),
      );
      return upload(new Request(url, { method: "PUT", headers, body: form }), context);
    };
    expect((await put(1)).status).toBe(200);
    expect((await get()).status).toBe(404);
    expect((await get(f.headers)).status).toBe(200);
    await db.prisma.competition.update({
      where: { id: f.competitionId },
      data: { status: "PUBLISHED" },
    });
    expect((await put(2)).status).toBe(200);
    expect(files.size).toBe(1);
    const response = await get();
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([255, 216, 255, 2]),
    );
    expect(
      (await remove(new Request(url, { method: "DELETE", headers: f.headers }), context)).status,
    ).toBe(204);
    expect(files.size).toBe(0);
    expect((await get()).status).toBe(404);
  });

  it("API-218/219/220/221 lưu màu, logo của từng cuộc thi và chặn khi đã lưu trữ", async () => {
    const f = await createdCompetition();
    const files = new Map<string, Uint8Array>();
    const deps = {
      prisma: () => db.prisma,
      now: () => now,
      putObject: (key: string, bytes: Uint8Array) => {
        files.set(key, bytes);
        return Promise.resolve();
      },
      deleteObject: (key: string) => {
        files.delete(key);
        return Promise.resolve();
      },
      readRulesFile: (key: string) => Promise.resolve(files.get(key) ?? null),
    };
    const save = apiRoute(
      updateCompetitionAppearanceEndpoint,
      createUpdateCompetitionAppearanceHandler(deps),
    );
    const upload = apiRoute(
      uploadCompetitionAppearanceAssetEndpoint,
      createUploadCompetitionAppearanceAssetHandler(deps),
    );
    const remove = apiRoute(
      deleteCompetitionAppearanceAssetEndpoint,
      createDeleteCompetitionAppearanceAssetHandler(deps),
    );
    const read = apiRoute(
      getCompetitionAppearanceAssetEndpoint,
      createGetCompetitionAppearanceAssetHandler(deps),
    );
    const url = `http://localhost/api/v1/organizer/competitions/${f.competitionId}/appearance`;
    const assetContext = {
      params: Promise.resolve({ competitionId: f.competitionId, asset: "logo" }),
    };
    const put = (body: unknown) =>
      save(
        new Request(url, { method: "PUT", headers: f.headers, body: JSON.stringify(body) }),
        competitionContext(f.competitionId),
      );
    const putLogo = (bytes: readonly number[]) => {
      const headers = new Headers(f.headers);
      headers.delete("content-type");
      const form = new FormData();
      form.set("file", new File([new Uint8Array(bytes)], "logo.jpg", { type: "image/jpeg" }));
      return upload(
        new Request(`${url}/logo`, { method: "PUT", headers, body: form }),
        assetContext,
      );
    };
    const get = (path: string, headers?: HeadersInit) =>
      read(new Request(`http://localhost${path}`, { headers }), {
        params: Promise.resolve({ slug: f.body.slug, asset: "logo" }),
      });

    const saved = await put({ themeColor: "#0F766E", prizeEmblem: "CUP" });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ themeColor: "#0f766e", prizeEmblem: "CUP" });
    expect((await put({ themeColor: "red", prizeEmblem: "CUP" })).status).toBe(400);

    expect((await putLogo([60, 115, 118, 103])).status).toBe(400);
    const first = (await (await putLogo([255, 216, 255, 1])).json()) as { logoUrl: string };
    const second = (await (await putLogo([255, 216, 255, 2])).json()) as { logoUrl: string };
    expect(second.logoUrl).not.toBe(first.logoUrl);
    expect(files.size).toBe(1);

    // Bản nháp chỉ Ban tổ chức xem được; đường dẫn đúng phiên bản được trình duyệt nhớ.
    expect((await get(second.logoUrl)).status).toBe(404);
    const current = await get(second.logoUrl, f.headers);
    expect(current.status).toBe(200);
    expect(current.headers.get("cache-control")).toContain("immutable");
    expect((await get(first.logoUrl, f.headers)).headers.get("cache-control")).toContain(
      "no-store",
    );

    const removed = await remove(
      new Request(`${url}/logo`, { method: "DELETE", headers: f.headers }),
      assetContext,
    );
    expect(removed.status).toBe(204);
    expect(files.size).toBe(0);

    await db.prisma.competition.update({
      where: { id: f.competitionId },
      data: { status: "ARCHIVED" },
    });
    expect((await put({ themeColor: null, prizeEmblem: "NONE" })).status).toBe(409);
  });

  const rulesPdf = new TextEncoder().encode(SAFE_PDF);
  const oldRulesKey = "competitions/private/rules/old.pdf";

  function rulesFileRequest(f: Awaited<ReturnType<typeof createdCompetition>>, file: File) {
    const headers = new Headers(f.headers);
    // Let Request generate the correct multipart boundary, not the fixture's JSON header.
    headers.delete("content-type");
    const form = new FormData();
    form.set("file", file);
    return new Request(
      `http://localhost/api/v1/organizer/competitions/${f.competitionId}/rules-file`,
      { method: "PUT", headers, body: form },
    );
  }

  it("API-86 saves and audits a safe PDF, then removes the previous object after commit", async () => {
    const f = await createdCompetition();
    await db.prisma.competition.update({
      where: { id: f.competitionId },
      data: { rulesFileKey: oldRulesKey },
    });
    const putObject = vi.fn(async (key: string, bytes: Uint8Array) => {
      expect(bytes).toEqual(rulesPdf);
      expect(key).toMatch(new RegExp(`^competitions/${f.competitionId}/rules/[^/]+\\.pdf$`));
      expect(
        (await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } }))
          .rulesFileKey,
      ).toBe(oldRulesKey);
    });
    const deleteObject = vi.fn(async (key: string) => {
      expect(key).toBe(oldRulesKey);
      expect(
        (await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } }))
          .rulesFileKey,
      ).toBe(putObject.mock.calls[0]?.[0]);
      expect(
        await db.prisma.auditLog.count({
          where: { action: "COMPETITION_RULES_FILE_UPLOADED", targetId: f.competitionId },
        }),
      ).toBe(1);
    });
    const upload = apiRoute(
      uploadOrganizerCompetitionRulesFileEndpoint,
      createUploadOrganizerCompetitionRulesFileHandler({
        prisma: () => db.prisma,
        now: () => now,
        putObject,
        deleteObject,
      }),
    );

    const response = await upload(
      rulesFileRequest(f, new File([rulesPdf], "rules.pdf", { type: "application/pdf" })),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ uploaded: true });
    expect(putObject).toHaveBeenCalledTimes(1);
    expect(deleteObject).toHaveBeenCalledTimes(1);
    expect(deleteObject).toHaveBeenCalledWith(oldRulesKey);
    const saved = await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } });
    expect(saved.rulesFileKey).toBe(putObject.mock.calls[0]?.[0]);
  });

  it.each([
    { label: "active content", content: ACTIVE_PDF },
    { label: "encryption", content: ENCRYPTED_PDF },
    { label: "an unreadable structure", content: "%PDF-1.7\nRules" },
  ])(
    "API-86 rejects a PDF with $label, preserving the previous object and audit",
    async (scenario) => {
      const f = await createdCompetition();
      await db.prisma.competition.update({
        where: { id: f.competitionId },
        data: { rulesFileKey: oldRulesKey },
      });
      const putObject = vi.fn(() => Promise.resolve());
      const deleteObject = vi.fn(() => Promise.resolve());
      const upload = apiRoute(
        uploadOrganizerCompetitionRulesFileEndpoint,
        createUploadOrganizerCompetitionRulesFileHandler({
          prisma: () => db.prisma,
          now: () => now,
          putObject,
          deleteObject,
        }),
      );

      const response = await upload(
        rulesFileRequest(f, new File([scenario.content], "rules.pdf", { type: "application/pdf" })),
        competitionContext(f.competitionId),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ errorCode: "INVALID_FILE_TYPE" });
      expect(putObject).not.toHaveBeenCalled();
      expect(deleteObject).not.toHaveBeenCalled();
      expect(
        (await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } }))
          .rulesFileKey,
      ).toBe(oldRulesKey);
      expect(
        await db.prisma.auditLog.count({
          where: { action: "COMPETITION_RULES_FILE_UPLOADED", targetId: f.competitionId },
        }),
      ).toBe(0);
    },
  );

  it("API-86 rejects an invalid PDF before storage", async () => {
    const f = await createdCompetition();
    const putObject = vi.fn(() => Promise.resolve());
    const deleteObject = vi.fn(() => Promise.resolve());
    const upload = apiRoute(
      uploadOrganizerCompetitionRulesFileEndpoint,
      createUploadOrganizerCompetitionRulesFileHandler({
        prisma: () => db.prisma,
        now: () => now,
        putObject,
        deleteObject,
      }),
    );
    const response = await upload(
      rulesFileRequest(f, new File(["not a PDF"], "rules.pdf", { type: "application/pdf" })),
      competitionContext(f.competitionId),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ errorCode: "INVALID_FILE_TYPE" });
    expect(putObject).not.toHaveBeenCalled();
    expect(deleteObject).not.toHaveBeenCalled();
    expect(
      (await db.prisma.competition.findUniqueOrThrow({ where: { id: f.competitionId } }))
        .rulesFileKey,
    ).toBeNull();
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
    await db.prisma.competitionOrganizer.updateMany({
      where: { userId: f.user.id },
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

describe("API-154 DELETE /api/v1/organizer/rounds/{roundId} on PostgreSQL", () => {
  async function createdRound(role = "LEAD", slug = baseBody.slug) {
    const f = await fixture("APPROVED", role, slug);
    const created = await routes().post(request("POST", f.headers, f.body));
    expect(created.status).toBe(201);
    const competition = z.object({ id: z.uuid() }).parse(await created.json());
    const round = await db.prisma.round.findFirstOrThrow({
      where: { competitionId: competition.id },
      orderBy: { seq: "asc" },
    });
    return { ...f, roundId: round.id, competitionId: competition.id };
  }

  it("deletes an unreferenced round and keeps the remaining sequence contiguous", async () => {
    const f = await createdRound();
    const next = await db.prisma.round.findUniqueOrThrow({
      where: { competitionId_seq: { competitionId: f.competitionId, seq: 2 } },
    });
    const response = await routes().deleteRound(deleteRoundRequest(f.roundId, f.headers), {
      params: Promise.resolve({ roundId: f.roundId }),
    });
    expect(response.status).toBe(204);
    expect(await db.prisma.round.findUnique({ where: { id: f.roundId } })).toBeNull();
    expect(await db.prisma.round.findUniqueOrThrow({ where: { id: next.id } })).toMatchObject({
      seq: 1,
    });
  });

  it.each(["UPCOMING", "OPEN", "CLOSED", "JUDGING", "DONE"])(
    "returns RESOURCE_IN_USE and preserves a %s round with a submission",
    async (status) => {
      const f = await createdRound();
      const team = await db.prisma.team.create({
        data: {
          competitionId: f.competitionId,
          name: "Đội có bài nộp",
          source: "DIRECT",
        },
      });
      await db.prisma.submission.create({ data: { teamId: team.id, roundId: f.roundId } });
      await db.prisma.round.update({ where: { id: f.roundId }, data: { status } });

      const response = await routes().deleteRound(deleteRoundRequest(f.roundId, f.headers), {
        params: Promise.resolve({ roundId: f.roundId }),
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ errorCode: "RESOURCE_IN_USE" });
      expect(await db.prisma.round.findUnique({ where: { id: f.roundId } })).not.toBeNull();
    },
  );

  it("fails closed for configured mentoring and hides another unit's round", async () => {
    const f = await createdRound();
    await db.prisma.round.update({
      where: { id: f.roundId },
      data: { mentoringEnabled: true },
    });
    const mentoring = await routes().deleteRound(deleteRoundRequest(f.roundId, f.headers), {
      params: Promise.resolve({ roundId: f.roundId }),
    });
    expect(mentoring.status).toBe(409);
    expect(await mentoring.json()).toMatchObject({ errorCode: "RESOURCE_IN_USE" });

    const other = await createdRound("LEAD", "ud-hackathon-other-unit");
    const hidden = await routes().deleteRound(deleteRoundRequest(other.roundId, f.headers), {
      params: Promise.resolve({ roundId: other.roundId }),
    });
    expect(hidden.status).toBe(404);
  });

  it("forbids a COLLABORATOR from deleting a round", async () => {
    const f = await createdRound();
    await db.prisma.organizerMember.updateMany({
      where: { organizerUnitId: f.unit.id, userId: f.user.id },
      data: { role: "COLLABORATOR" },
    });
    await db.prisma.competitionOrganizer.updateMany({
      where: { userId: f.user.id },
      data: { role: "COLLABORATOR" },
    });
    const response = await routes().deleteRound(deleteRoundRequest(f.roundId, f.headers), {
      params: Promise.resolve({ roundId: f.roundId }),
    });
    expect(response.status).toBe(403);
  });
});

describe("API-87 PATCH round status on PostgreSQL", () => {
  it("opens after opensAt, refuses early close and skipping states, and closes at the deadline", async () => {
    const f = await fixture();
    const created = await routes().post(request("POST", f.headers, f.body));
    expect(created.status).toBe(201);
    const { id: competitionId } = z.object({ id: z.uuid() }).parse(await created.json());
    await addRulesFile(competitionId);
    const published = await routes().publish(
      competitionRequest("POST", competitionId, f.headers),
      competitionContext(competitionId),
    );
    expect(published.status).toBe(200);
    const round = await db.prisma.round.findUniqueOrThrow({
      where: { competitionId_seq: { competitionId, seq: 1 } },
    });
    const updateStatus = (status: string) =>
      routes().updateRoundStatus(
        new Request(`http://localhost/api/v1/organizer/rounds/${round.id}/status`, {
          method: "PATCH",
          headers: f.headers,
          body: JSON.stringify({ status }),
        }),
        { params: Promise.resolve({ roundId: round.id }) },
      );

    const tooEarly = await updateStatus("OPEN");
    expect(tooEarly.status).toBe(409);
    expect(await tooEarly.json()).toMatchObject({ details: { reason: "ROUND_NOT_STARTED" } });
    await db.prisma.round.update({
      where: { id: round.id },
      data: { opensAt: new Date(now.getTime() - 60_000) },
    });
    expect((await updateStatus("JUDGING")).status).toBe(409);
    expect((await updateStatus("OPEN")).status).toBe(200);
    const beforeDeadline = await updateStatus("CLOSED");
    expect(beforeDeadline.status).toBe(409);
    expect(await beforeDeadline.json()).toMatchObject({
      details: { reason: "DEADLINE_NOT_REACHED" },
    });
    await db.prisma.round.update({
      where: { id: round.id },
      data: { submissionDeadline: now },
    });
    expect((await updateStatus("CLOSED")).status).toBe(200);
    expect((await updateStatus("DONE")).status).toBe(409);
    expect(await db.prisma.round.findUniqueOrThrow({ where: { id: round.id } })).toMatchObject({
      status: "CLOSED",
    });
  });
});
