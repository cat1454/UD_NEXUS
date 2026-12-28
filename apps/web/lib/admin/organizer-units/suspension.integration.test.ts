// API-207: tạm dừng, mở lại đơn vị và các thao tác bị chặn (ADR-55) trên PostgreSQL thật.
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { organizerUnitDeps } from "@/lib/organizer/units/deps";
import { requireSession } from "@/lib/auth/guard";
import { createOrganizerInvitationHandler } from "@/lib/invitations/create";
import { createOrganizerInvitationEndpoint } from "@/lib/invitations/create-contract";
import { defaultChildUnitDeps } from "@/lib/organizer/child-units/deps";
import { reviewChildUnitEndpoint } from "@/lib/organizer/child-units/endpoints";
import { createReviewChildUnitHandler } from "@/lib/organizer/child-units/handlers";
import {
  createOrganizerCompetitionEndpoint,
  publishOrganizerCompetitionEndpoint,
} from "@/lib/organizer/competitions/endpoints";
import {
  createCreateOrganizerCompetitionHandler,
  createPublishOrganizerCompetitionHandler,
} from "@/lib/organizer/competitions/handlers";
import { updateOrganizerRoundStatusEndpoint } from "@/lib/organizer/rounds/endpoints";
import { createUpdateOrganizerRoundStatusHandler } from "@/lib/organizer/rounds/handlers";
import {
  createOrganizerUnitEndpoint,
  listParentUnitCandidatesEndpoint,
} from "@/lib/organizer/units/endpoints";
import {
  createCreateOrganizerUnitHandler,
  createListParentUnitCandidatesHandler,
} from "@/lib/organizer/units/handlers";
import { createTeamEndpoint } from "@/lib/teams/endpoints";
import { createCreateTeamHandler } from "@/lib/teams/handlers";
import { generateTeamInviteCredentials } from "@/lib/teams/invite-crypto";

import { suspendOrganizerUnitEndpoint } from "./endpoints";
import { createSuspendOrganizerUnitHandler } from "./suspension";
import { callRoute, createActor, createTestUnit, type TestActor } from "./units-fixture";

const NOW = new Date("2026-12-24T08:00:00.000Z");
const DAY_MS = 86_400_000;
const REASON = "Đăng cuộc thi sai quy định";
const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

let db: IsolatedTestDatabase;

const deps = { ...organizerUnitDeps, prisma: () => db.prisma, now: () => NOW };
const suspension = apiRoute(suspendOrganizerUnitEndpoint, createSuspendOrganizerUnitHandler(deps));
const invite = apiRoute(
  createOrganizerInvitationEndpoint,
  createOrganizerInvitationHandler({ ...deps, session: requireSession }),
);
const reviewChild = apiRoute(
  reviewChildUnitEndpoint,
  createReviewChildUnitHandler({ ...defaultChildUnitDeps, ...deps }),
);
const register = apiRoute(createOrganizerUnitEndpoint, createCreateOrganizerUnitHandler(deps));
const candidates = apiRoute(
  listParentUnitCandidatesEndpoint,
  createListParentUnitCandidatesHandler(deps),
);
const createCompetition = apiRoute(
  createOrganizerCompetitionEndpoint,
  createCreateOrganizerCompetitionHandler(deps),
);
const publish = apiRoute(
  publishOrganizerCompetitionEndpoint,
  createPublishOrganizerCompetitionHandler(deps),
);
const updateRoundStatus = apiRoute(
  updateOrganizerRoundStatusEndpoint,
  createUpdateOrganizerRoundStatusHandler(deps),
);
const createTeam = apiRoute(
  createTeamEndpoint,
  createCreateTeamHandler({
    ...deps,
    generateInvite: generateTeamInviteCredentials,
    webOrigin: () => "http://localhost:3000",
    inviteTtlDays: () => 7,
  }),
);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t543_suspend");
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => db?.drop());

async function setup() {
  const factories = createTestFactories(db.prisma);
  const { id: universityId } = await factories.university();
  const [admin, lead] = [
    await createActor(db.prisma, NOW, { systemRole: "ADMIN" }),
    await createActor(db.prisma, NOW),
  ];
  const unit = await createTestUnit(db.prisma, {
    unitType: "STUDENT_ASSOCIATION",
    universityId,
    leadId: lead.id,
  });
  const change = (suspended: boolean, actor: TestActor = admin, unitId = unit.id) =>
    callRoute(suspension, {
      actor,
      method: "PUT",
      params: { unitId },
      body: { suspended, reason: REASON },
    });
  return { factories, universityId, admin, lead, unit, change };
}

const competitionBody = (unitId: string) => ({
  unitId,
  template: "HACKATHON_48H",
  title: "Cuộc thi mới",
  slug: "cuoc-thi-moi",
  field: "AI",
  registrationDeadline: daysFromNow(7).toISOString(),
  teamSizeMin: 2,
  teamSizeMax: 5,
  minUniversities: 2,
  rounds: [
    {
      name: "Vòng 1",
      opensAt: daysFromNow(8).toISOString(),
      deadlineAt: daysFromNow(9).toISOString(),
      judgingDeadlineAt: null,
    },
  ],
  rubric: ["Tác động", "Khả thi", "Sáng tạo"].map((name, index) => ({
    name,
    description: null,
    priority: index + 1,
  })),
  dropPrompt: "Tìm đồng đội.",
  dropQuestions: ["Bạn mạnh gì?"],
  // Phiên ghép đội luôn bắt đầu lúc 20 giờ Việt Nam.
  dropSchedule: [{ startsAt: "2026-12-26T13:00:00.000Z" }],
});

describe("API-207 tạm dừng và mở lại", () => {
  it("ghi nhật ký có lý do, báo thành viên và không đổi status", async () => {
    const f = await setup();
    expect(await f.change(true)).toMatchObject({
      status: 200,
      body: { status: "APPROVED", suspendedAt: NOW.toISOString(), suspendedReason: REASON },
    });
    expect(await f.change(false)).toMatchObject({
      status: 200,
      body: { status: "APPROVED", suspendedAt: null, suspendedReason: null },
    });

    const audits = await db.prisma.auditLog.findMany({
      where: { targetId: f.unit.id },
      orderBy: { id: "asc" },
    });
    expect(audits).toMatchObject([
      { action: "ORGANIZER_UNIT_SUSPENDED", reason: REASON, actorId: f.admin.id },
      { action: "ORGANIZER_UNIT_REOPENED", reason: REASON, actorId: f.admin.id },
    ]);
    const events = await db.prisma.outboxEvent.findMany({ orderBy: { createdAt: "asc" } });
    expect(events).toHaveLength(2);
    for (const event of events)
      expect(event).toMatchObject({ eventType: "NOTIFY", payload: { recipientIds: [f.lead.id] } });
  });

  it("409 khi đã ở trạng thái đó hoặc chưa duyệt; 400 khi thiếu lý do; 403 khi không phải Quản trị", async () => {
    const f = await setup();
    const pending = await createTestUnit(db.prisma, {
      unitType: "CLUB",
      universityId: f.universityId,
      status: "PENDING",
    });
    expect((await f.change(false)).status).toBe(409);
    expect((await f.change(true, f.admin, pending.id)).status).toBe(409);
    expect((await f.change(true, f.lead)).status).toBe(403);
    expect((await f.change(true, f.admin, f.admin.id)).status).toBe(404);
    const blank = { suspended: true, reason: "  " };
    expect(
      await callRoute(suspension, {
        actor: f.admin,
        method: "PUT",
        params: { unitId: f.unit.id },
        body: blank,
      }),
    ).toMatchObject({ status: 400 });

    const results = await Promise.all([f.change(true), f.change(true)]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await db.prisma.auditLog.count()).toBe(1);
  });

  it("mở lại thì hồ sơ cấp dưới đang chờ được tính hạn từ đầu", async () => {
    const f = await setup();
    const child = (status: string) =>
      createTestUnit(db.prisma, {
        unitType: "CLUB",
        universityId: f.universityId,
        parentId: f.unit.id,
        status,
        submittedAt: daysFromNow(-10),
      });
    const [waiting, approved] = [await child("PENDING"), await child("APPROVED")];
    await f.change(true);
    await f.change(false);
    const submittedAt = async (id: string) =>
      (await db.prisma.organizerUnit.findUniqueOrThrow({ where: { id } })).submittedAt;
    expect(await submittedAt(waiting.id)).toEqual(NOW);
    expect(await submittedAt(approved.id)).toEqual(daysFromNow(-10));
  });
});

describe("đơn vị đang tạm dừng", () => {
  const FORBIDDEN = {
    status: 403,
    body: { errorCode: "FORBIDDEN", message: "Đơn vị đang bị tạm dừng." },
  };

  it("không tạo và không phát hành cuộc thi", async () => {
    const f = await setup();
    const draft = await f.factories.competition({
      organizerUnitId: f.unit.id,
      createdById: f.lead.id,
      status: "DRAFT",
    });
    await f.change(true);
    expect(
      await callRoute(createCompetition, { actor: f.lead, body: competitionBody(f.unit.id) }),
    ).toMatchObject(FORBIDDEN);
    expect(
      await callRoute(publish, { actor: f.lead, params: { competitionId: draft.id } }),
    ).toMatchObject(FORBIDDEN);

    await f.change(false);
    expect(
      (await callRoute(createCompetition, { actor: f.lead, body: competitionBody(f.unit.id) }))
        .status,
    ).toBe(201);
  });

  it("không mời thành viên và không duyệt cấp dưới", async () => {
    const f = await setup();
    const child = await createTestUnit(db.prisma, {
      unitType: "CLUB",
      universityId: f.universityId,
      parentId: f.unit.id,
      status: "PENDING",
    });
    await f.change(true);
    expect(
      await callRoute(invite, {
        actor: f.lead,
        params: { unitId: f.unit.id },
        body: { email: "ban@example.test", role: "COLLABORATOR" },
      }),
    ).toMatchObject(FORBIDDEN);
    expect(
      await callRoute(reviewChild, {
        actor: f.lead,
        method: "PATCH",
        params: { unitId: f.unit.id, childUnitId: child.id },
        body: { decision: "APPROVE", reason: "Đủ hồ sơ" },
      }),
    ).toMatchObject(FORBIDDEN);
    expect(
      await db.prisma.organizerUnit.findUniqueOrThrow({ where: { id: child.id } }),
    ).toMatchObject({ status: "PENDING" });
  });

  it("không có trong danh sách chọn cấp trên và không đăng ký trực thuộc được", async () => {
    const f = await setup();
    const student = await createActor(db.prisma, NOW);
    const listParents = () =>
      callRoute(candidates, {
        actor: student,
        method: "GET",
        query: `?unitType=CLUB&universityId=${f.universityId}`,
      });
    expect((await listParents()).body).toMatchObject({ data: [{ id: f.unit.id }] });
    await f.change(true);
    expect((await listParents()).body).toEqual({ data: [] });
    expect(
      await callRoute(register, {
        actor: student,
        body: {
          name: "CLB mới",
          unitType: "CLUB",
          universityId: f.universityId,
          parentUnitId: f.unit.id,
          contactName: "Đại diện",
          contactEmail: "clb@example.test",
          evidenceUrl: "https://example.test/proof",
        },
      }),
    ).toMatchObject({ status: 409, body: { message: "Đơn vị quản lý đang bị tạm dừng." } });
  });

  it("cuộc thi đã phát hành vẫn nhận đội và Ban tổ chức vẫn chuyển vòng", async () => {
    const f = await setup();
    const competition = await f.factories.competition({
      organizerUnitId: f.unit.id,
      createdById: f.lead.id,
      status: "PUBLISHED",
      registrationDeadline: daysFromNow(7),
    });
    const round = await db.prisma.round.create({
      data: {
        competitionId: competition.id,
        name: "Vòng 1",
        seq: 1,
        opensAt: daysFromNow(-1),
        submissionDeadline: daysFromNow(9),
        status: "UPCOMING",
      },
    });
    await f.change(true);

    const student = await createActor(db.prisma, NOW);
    await db.prisma.user.update({
      where: { id: student.id },
      data: { universityId: f.universityId, verificationStatus: "DOMAIN_VERIFIED" },
    });
    expect(
      await callRoute(createTeam, {
        actor: student,
        body: { competitionId: competition.id, name: "Đội mới" },
      }),
    ).toMatchObject({ status: 201 });
    expect(
      await callRoute(updateRoundStatus, {
        actor: f.lead,
        method: "PATCH",
        params: { roundId: round.id },
        body: { status: "OPEN" },
      }),
    ).toMatchObject({ status: 200 });
  });
});
