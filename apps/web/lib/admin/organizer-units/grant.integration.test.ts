// API-205, API-206: Quản trị ĐHĐN cấp đơn vị và mời Chủ trì (ADR-55) trên PostgreSQL thật.
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { createAcceptReceivedInvitationHandler } from "@/lib/invitations/accept";
import { acceptReceivedInvitationEndpoint } from "@/lib/invitations/endpoints";

import {
  grantOrganizerUnitEndpoint,
  inviteUnitLeadEndpoint,
  listAdminOrganizerUnitsEndpoint,
} from "./endpoints";
import { createGrantOrganizerUnitHandler, createInviteUnitLeadHandler } from "./grant";
import { createListAdminOrganizerUnitsHandler } from "./handlers";
import { callRoute, createActor, createTestUnit, type TestActor } from "./units-fixture";

const NOW = new Date("2026-12-24T08:00:00.000Z");
const DAY_MS = 86_400_000;
const LEAD_EMAIL = "chu-tri@example.test";

let db: IsolatedTestDatabase;
let clock = NOW;
let admin: TestActor;

const deps = { prisma: () => db.prisma, now: () => clock };
const grant = apiRoute(grantOrganizerUnitEndpoint, createGrantOrganizerUnitHandler(deps));
const inviteLead = apiRoute(inviteUnitLeadEndpoint, createInviteUnitLeadHandler(deps));
const list = apiRoute(listAdminOrganizerUnitsEndpoint, createListAdminOrganizerUnitsHandler(deps));
const accept = apiRoute(
  acceptReceivedInvitationEndpoint,
  createAcceptReceivedInvitationHandler({ ...deps, session: requireSession }),
);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t543_grant");
}, 120_000);
beforeEach(async () => {
  await db.reset();
  clock = NOW;
  admin = await createActor(db.prisma, NOW, { systemRole: "ADMIN" });
});
afterAll(async () => db?.drop());

const body = (patch: Record<string, unknown> = {}) => ({
  name: "Đoàn Thanh niên ĐHĐN",
  unitType: "YOUTH_UNION",
  leadName: "Nguyễn Văn A",
  leadEmail: LEAD_EMAIL,
  ...patch,
});
const grantUnit = (patch?: Record<string, unknown>, actor = admin) =>
  callRoute(grant, { actor, body: body(patch) });
const resend = (unitId: string, leadEmail = LEAD_EMAIL, actor = admin) =>
  callRoute(inviteLead, { actor, params: { unitId }, body: { leadName: "Người mới", leadEmail } });
const pendingInvitation = () =>
  db.prisma.invitation.findFirstOrThrow({ where: { status: "PENDING" } });

describe("API-118 danh sách đơn vị", () => {
  it("lọc theo trạng thái và trường, phân trang, kèm hạn tự duyệt", async () => {
    const factories = createTestFactories(db.prisma);
    const [first, second] = [await factories.university(), await factories.university()];
    const parent = await createTestUnit(db.prisma, {
      unitType: "STUDENT_ASSOCIATION",
      universityId: first.id,
    });
    const club = (universityId: string, parentId: string | null) =>
      createTestUnit(db.prisma, {
        unitType: "CLUB",
        universityId,
        parentId,
        status: "PENDING",
        submittedAt: NOW,
      });
    const waiting = await club(first.id, parent.id);
    await club(second.id, null);
    const read = async (query: string) =>
      (await callRoute(list, { actor: admin, method: "GET", query })).body;

    expect(await read(`?status=PENDING&universityId=${first.id}&page=1&size=1`)).toMatchObject({
      data: [
        {
          id: waiting.id,
          parentUnit: { id: parent.id, name: parent.name },
          autoApproveAt: new Date(NOW.getTime() + 15 * DAY_MS).toISOString(),
        },
      ],
      meta: { page: 1, size: 1, total: 1, totalPages: 1 },
    });
    expect(await read(`?status=PENDING&universityId=${second.id}`)).toMatchObject({
      data: [{ parentUnit: null, autoApproveAt: null }],
    });
  });
});

describe("API-205 cấp đơn vị", () => {
  it("đơn vị APPROVED ngay, kèm lời mời, sự kiện gửi thư và nhật ký", async () => {
    const result = await grantUnit();
    expect(result).toMatchObject({
      status: 201,
      body: {
        status: "APPROVED",
        universityId: null,
        parentUnit: null,
        hasLead: false,
        leadInvitation: { email: LEAD_EMAIL, status: "PENDING" },
      },
    });
    const unitId = String(result.body.id);
    const invitation = await pendingInvitation();
    expect(invitation).toMatchObject({ organizerUnitId: unitId, memberRole: "LEAD" });
    expect(await db.prisma.outboxEvent.findMany()).toMatchObject([
      { eventType: "SEND_ORGANIZER_INVITATION", aggregateId: invitation.id },
    ]);
    const audits = await db.prisma.auditLog.findMany({ where: { targetId: unitId } });
    expect(audits).toMatchObject([{ action: "ORGANIZER_UNIT_GRANTED", actorId: admin.id }]);
    expect(JSON.stringify(audits[0]?.afterData)).not.toContain(LEAD_EMAIL);
    expect(
      await db.prisma.organizerUnit.findUniqueOrThrow({ where: { id: unitId } }),
    ).toMatchObject({ contactUserId: null, reviewedById: admin.id });
  });

  it("trùng tên hoặc đã có Đoàn cấp ĐHĐN thì 409 và không để lại lời mời", async () => {
    expect((await grantUnit()).status).toBe(201);
    expect(await grantUnit({ name: "Đoàn khác" })).toMatchObject({
      status: 409,
      body: { errorCode: "CONFLICT", message: "Đại học Đà Nẵng đã có đơn vị loại này." },
    });
    expect(
      await grantUnit({ name: "ĐOÀN THANH NIÊN ĐHĐN", unitType: "EQUIVALENT_UNIT" }),
    ).toMatchObject({ status: 409, body: { message: "Tên đơn vị đã được sử dụng." } });
    expect(await db.prisma.invitation.count()).toBe(1);
  });

  it("hai yêu cầu cấp Hội cùng lúc chỉ một yêu cầu được", async () => {
    const unitType = "STUDENT_ASSOCIATION";
    const results = await Promise.all([
      grantUnit({ unitType, name: "Hội 1" }),
      grantUnit({ unitType, name: "Hội 2" }),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await db.prisma.organizerUnit.count()).toBe(1);
  });

  it("Ban/Đơn vị tương đương thuộc trường hoặc cấp ĐHĐN; Đoàn, Hội không nhận trường", async () => {
    const { id: universityId } = await createTestFactories(db.prisma).university();
    const unitType = "EQUIVALENT_UNIT";
    expect(await grantUnit({ unitType, name: "Ban 1", universityId })).toMatchObject({
      status: 201,
      body: { universityId },
    });
    expect((await grantUnit({ unitType, name: "Ban 2" })).status).toBe(201);
    expect((await grantUnit({ universityId })).body).toMatchObject({
      errorCode: "VALIDATION_ERROR",
    });
    expect((await grantUnit({ unitType: "CLUB" })).status).toBe(400);
  });

  it("không phải Quản trị thì 403", async () => {
    const student = await createActor(db.prisma, NOW);
    expect((await grantUnit({}, student)).status).toBe(403);
    expect(await db.prisma.organizerUnit.count()).toBe(0);
  });
});

describe("Chủ trì nhận lời mời", () => {
  it("đăng nhập đúng email thì thành Chủ trì và người đại diện", async () => {
    const unitId = String((await grantUnit()).body.id);
    const { id: invitationId } = await pendingInvitation();
    const stranger = await createActor(db.prisma, NOW);
    expect(await callRoute(accept, { actor: stranger, params: { invitationId } })).toMatchObject({
      status: 409,
    });

    const lead = await createActor(db.prisma, NOW, { email: LEAD_EMAIL });
    expect((await callRoute(accept, { actor: lead, params: { invitationId } })).status).toBe(200);
    expect(
      await db.prisma.organizerUnit.findUniqueOrThrow({
        where: { id: unitId },
        include: { members: true },
      }),
    ).toMatchObject({ contactUserId: lead.id, members: [{ userId: lead.id, role: "LEAD" }] });
    expect((await callRoute(list, { actor: admin, method: "GET" })).body).toMatchObject({
      data: [{ hasLead: true, leadInvitation: null }],
    });
  });
});

describe("API-206 gửi lại hoặc đổi lời mời", () => {
  it("đổi email thì lời mời cũ hết hiệu lực và người liên hệ đổi theo", async () => {
    const unitId = String((await grantUnit()).body.id);
    const old = await pendingInvitation();
    clock = new Date(NOW.getTime() + 1_000);
    expect(await resend(unitId, "dung@example.test")).toMatchObject({
      status: 201,
      body: {
        contactName: "Người mới",
        contactEmail: "dung@example.test",
        leadInvitation: { email: "dung@example.test", status: "PENDING" },
      },
    });
    expect(await db.prisma.invitation.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({
      status: "REVOKED",
      revokedById: admin.id,
    });
    const wrongPerson = await createActor(db.prisma, NOW, { email: LEAD_EMAIL });
    expect(
      (await callRoute(accept, { actor: wrongPerson, params: { invitationId: old.id } })).status,
    ).toBe(409);
  });

  it("lời mời hết hạn hiện EXPIRED, không nhận được và gửi lại được", async () => {
    const unitId = String((await grantUnit()).body.id);
    const { id: invitationId } = await pendingInvitation();
    clock = new Date(NOW.getTime() + 7 * DAY_MS);
    const [later, lead] = [
      await createActor(db.prisma, clock, { systemRole: "ADMIN" }),
      await createActor(db.prisma, clock, { email: LEAD_EMAIL }),
    ];
    expect((await callRoute(list, { actor: later, method: "GET" })).body).toMatchObject({
      data: [{ leadInvitation: { status: "EXPIRED" } }],
    });
    expect((await callRoute(accept, { actor: lead, params: { invitationId } })).status).toBe(409);

    expect((await resend(unitId, LEAD_EMAIL, later)).status).toBe(201);
    const renewed = await pendingInvitation();
    expect(
      (await callRoute(accept, { actor: lead, params: { invitationId: renewed.id } })).status,
    ).toBe(200);
  });

  it("hai lượt gửi lại cùng lúc chỉ một lượt được", async () => {
    const unitId = String((await grantUnit()).body.id);
    clock = new Date(NOW.getTime() + 60_000);
    const results = await Promise.all([resend(unitId), resend(unitId)]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await db.prisma.invitation.count({ where: { status: "PENDING" } })).toBe(1);
  });

  it("đã có Chủ trì thì 409; không phải Quản trị thì 403; không có đơn vị thì 404", async () => {
    const unitId = String((await grantUnit()).body.id);
    const lead = await createActor(db.prisma, NOW, { email: LEAD_EMAIL });
    expect((await resend(unitId, "khac@example.test", lead)).status).toBe(403);
    expect((await resend(admin.id)).status).toBe(404);

    const { id: invitationId } = await pendingInvitation();
    await callRoute(accept, { actor: lead, params: { invitationId } });
    expect(await resend(unitId, "khac@example.test")).toMatchObject({
      status: 409,
      body: { message: "Đơn vị đã có Chủ trì." },
    });
  });
});
