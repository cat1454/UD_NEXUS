// API-193…196 và nhận lời mời Ban Tổ Chức cuộc thi (T-438) trên PostgreSQL thật. Cần DATABASE_URL.
import { createHash, randomBytes } from "node:crypto";

import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { createAcceptOrganizerInvitationHandler } from "@/lib/invitations/accept";
import { createCompetitionOrganizerInvitationHandler } from "@/lib/invitations/create-competition-organizer";
import { acceptOrganizerInvitationEndpoint } from "@/lib/invitations/endpoints";

import {
  assignCompetitionOrganizerEndpoint,
  createCompetitionOrganizerInvitationEndpoint,
  listCompetitionOrganizersEndpoint,
  revokeCompetitionOrganizerEndpoint,
} from "./endpoints";
import {
  createAssignCompetitionOrganizerHandler,
  createListCompetitionOrganizersHandler,
  createRevokeCompetitionOrganizerHandler,
} from "./handlers";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-15T12:00:00Z");

type TestUser = Awaited<ReturnType<ReturnType<typeof createTestFactories>["user"]>>;
type Headers_ = Record<string, string>;

let db: TestDatabase;
let prisma: PrismaClient;
let factories: ReturnType<typeof createTestFactories>;
let clock = NOW;

beforeAll(async () => {
  db = await createTestDatabase("it_competition_staff");
  prisma = db.prisma;
  factories = createTestFactories(prisma);
}, 120_000);
afterAll(async () => {
  await db?.drop();
});

const deps = { prisma: () => prisma, now: () => clock };
const routes = {
  list: apiRoute(listCompetitionOrganizersEndpoint, createListCompetitionOrganizersHandler(deps)),
  invite: apiRoute(
    createCompetitionOrganizerInvitationEndpoint,
    createCompetitionOrganizerInvitationHandler(deps),
  ),
  assign: apiRoute(
    assignCompetitionOrganizerEndpoint,
    createAssignCompetitionOrganizerHandler(deps),
  ),
  revoke: apiRoute(
    revokeCompetitionOrganizerEndpoint,
    createRevokeCompetitionOrganizerHandler(deps),
  ),
  accept: apiRoute(
    acceptOrganizerInvitationEndpoint,
    createAcceptOrganizerInvitationHandler({ ...deps, session: requireSession }),
  ),
};

async function loginAs(user: TestUser): Promise<Headers_> {
  const { token } = await createSession(prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now: clock,
  });
  await prisma.consentRecord.create({
    data: {
      userId: user.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: clock,
    },
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

async function send(
  route: (
    request: Request,
    context: { params: Promise<Record<string, string>> },
  ) => Promise<Response>,
  method: string,
  headers: Headers_,
  params: Record<string, string>,
  body?: unknown,
): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const response = await route(
    new Request("http://localhost/api/v1/test", {
      method,
      headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve(params) },
  );
  const text = await response.text();
  return {
    status: response.status,
    body: text === "" ? null : (JSON.parse(text) as Record<string, unknown>),
  };
}

async function setup() {
  clock = NOW;
  const unit = await factories.organizerUnit({ status: "APPROVED" });
  const competition = await factories.competition({ organizerUnitId: unit.id });
  const [unitLead, lead, collaborator, unitMember, outsider] = await Promise.all(
    Array.from({ length: 5 }, () => factories.user()),
  );
  if (!unitLead || !lead || !collaborator || !unitMember || !outsider)
    throw new Error("Thiếu user");
  await prisma.organizerMember.createMany({
    data: [
      { organizerUnitId: unit.id, userId: unitLead.id, role: "LEAD" },
      { organizerUnitId: unit.id, userId: unitMember.id, role: "COLLABORATOR" },
    ],
  });
  await prisma.competitionOrganizer.createMany({
    data: [
      { competitionId: competition.id, userId: lead.id, role: "LEAD" },
      { competitionId: competition.id, userId: collaborator.id, role: "COLLABORATOR" },
    ],
  });
  const competitionId = competition.id;
  return {
    unit,
    competitionId,
    unitLead,
    lead,
    collaborator,
    unitMember,
    outsider,
    list: (headers: Headers_) => send(routes.list, "GET", headers, { competitionId }),
    invite: (headers: Headers_, email: string, role = "COLLABORATOR") =>
      send(routes.invite, "POST", headers, { competitionId }, { email, role }),
    assign: (headers: Headers_, userId: string, role: string) =>
      send(routes.assign, "PUT", headers, { competitionId, userId }, { role }),
    revoke: (headers: Headers_, userId: string) =>
      send(routes.revoke, "DELETE", headers, { competitionId, userId }),
  };
}

/** Worker thay `token_hash` bằng băm của token thật lúc gửi thư; ở đây làm đúng bước đó. */
async function issueToken(invitationId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await prisma.invitation.update({
    where: { id: invitationId },
    data: { tokenHash: createHash("sha256").update(token).digest("hex") },
  });
  return token;
}

const accept = (headers: Headers_, token: string) =>
  send(routes.accept, "POST", headers, { token });

const roleOf = (competitionId: string, userId: string) =>
  prisma.competitionOrganizer.findUnique({
    where: { competitionId_userId: { competitionId, userId } },
    select: { role: true, revokedAt: true },
  });

const auditActions = async (targetId: string) =>
  (
    await prisma.auditLog.findMany({
      where: { targetId },
      select: { action: true, actorRole: true },
      orderBy: { id: "asc" },
    })
  ).map(({ action, actorRole }) => `${action}:${actorRole}`);

describe("API-195 giao và đổi vai trò", () => {
  it("Chủ trì đơn vị chỉ định thành viên đơn vị làm Chủ trì cuộc thi và ghi nhật ký", async () => {
    const f = await setup();
    const headers = await loginAs(f.unitLead);

    expect(await f.assign(headers, f.unitMember.id, "LEAD")).toEqual({
      status: 200,
      body: { competitionId: f.competitionId, userId: f.unitMember.id, role: "LEAD" },
    });

    expect(await roleOf(f.competitionId, f.unitMember.id)).toEqual({
      role: "LEAD",
      revokedAt: null,
    });
    expect(await auditActions(f.unitMember.id)).toEqual(["COMPETITION_ORGANIZER_ASSIGNED:LEAD"]);
  });

  it("Chủ trì cuộc thi đổi vai trò; gửi lại cùng vai trò không ghi thêm nhật ký", async () => {
    const f = await setup();
    const headers = await loginAs(f.lead);

    await f.assign(headers, f.collaborator.id, "LEAD");
    expect((await f.assign(headers, f.collaborator.id, "LEAD")).status).toBe(200);

    expect(await auditActions(f.collaborator.id)).toEqual([
      "COMPETITION_ORGANIZER_ROLE_CHANGED:LEAD",
    ]);
  });

  it("người ngoài đơn vị phải được mời, không giao thẳng được", async () => {
    const f = await setup();
    const result = await f.assign(await loginAs(f.lead), f.outsider.id, "COLLABORATOR");
    expect(result).toMatchObject({ status: 404, body: { errorCode: "NOT_FOUND" } });
    expect(await roleOf(f.competitionId, f.outsider.id)).toBeNull();
  });
});

describe("Phạm vi quyền", () => {
  it("Cộng tác viên cuộc thi nhận 403; người ngoài và thành viên đơn vị chưa được giao nhận 404", async () => {
    const f = await setup();
    const statuses = async (user: TestUser) => {
      const headers = await loginAs(user);
      return [
        (await f.invite(headers, "new@example.test")).status,
        (await f.assign(headers, f.collaborator.id, "LEAD")).status,
        (await f.revoke(headers, f.lead.id)).status,
      ];
    };
    expect(await statuses(f.collaborator)).toEqual([403, 403, 403]);
    expect(await statuses(f.unitMember)).toEqual([404, 404, 404]);
    expect(await statuses(f.outsider)).toEqual([404, 404, 404]);
  });

  it("danh sách chỉ trả email lời mời cho Chủ trì", async () => {
    const f = await setup();
    await f.invite(await loginAs(f.lead), "new@example.test");

    expect((await f.list(await loginAs(f.unitLead))).body).toMatchObject({
      canManage: true,
      invitations: [{ email: "new@example.test", role: "COLLABORATOR", status: "PENDING" }],
    });
    const collaboratorView = await f.list(await loginAs(f.collaborator));
    expect(collaboratorView.body).toMatchObject({ canManage: false, invitations: [] });
    expect(collaboratorView.body?.organizers).toHaveLength(2);
    expect((await f.list(await loginAs(f.unitMember))).status).toBe(404);
  });

  it("đơn vị không còn được duyệt thì không đổi được Ban Tổ Chức", async () => {
    const f = await setup();
    await prisma.organizerUnit.update({ where: { id: f.unit.id }, data: { status: "PENDING" } });
    const headers = await loginAs(f.lead);
    for (const result of [
      await f.invite(headers, "new@example.test"),
      await f.assign(headers, f.collaborator.id, "LEAD"),
      await f.revoke(headers, f.collaborator.id),
    ])
      expect(result.body).toMatchObject({ errorCode: "UNIT_NOT_APPROVED" });
  });
});

describe("Chủ trì cuối cùng", () => {
  it("không gỡ hoặc hạ được, kể cả khi người gọi là Chủ trì đơn vị", async () => {
    const f = await setup();
    const headers = await loginAs(f.unitLead);
    expect(await f.revoke(headers, f.lead.id)).toMatchObject({
      status: 409,
      body: { errorCode: "CONFLICT" },
    });
    expect((await f.assign(headers, f.lead.id, "COLLABORATOR")).status).toBe(409);
    expect(await roleOf(f.competitionId, f.lead.id)).toEqual({ role: "LEAD", revokedAt: null });
    expect(await auditActions(f.lead.id)).toEqual([]);
  });

  it("hai yêu cầu đồng thời gỡ và hạ hai Chủ trì thì luôn còn đúng một", async () => {
    const f = await setup();
    const headers = await loginAs(f.unitLead);
    await f.assign(headers, f.collaborator.id, "LEAD");

    const results = await Promise.all([
      f.revoke(headers, f.lead.id),
      f.assign(headers, f.collaborator.id, "COLLABORATOR"),
    ]);

    expect(results.filter(({ status }) => status === 409)).toHaveLength(1);
    expect(
      await prisma.competitionOrganizer.count({
        where: { competitionId: f.competitionId, role: "LEAD", revokedAt: null },
      }),
    ).toBe(1);
  });
});

describe("API-196 thu hồi", () => {
  it("có hiệu lực ngay ở yêu cầu kế tiếp, giao lại được và ghi nhật ký", async () => {
    const f = await setup();
    const leadHeaders = await loginAs(f.lead);
    const collaboratorHeaders = await loginAs(f.collaborator);
    expect((await f.list(collaboratorHeaders)).status).toBe(200);

    expect((await f.revoke(leadHeaders, f.collaborator.id)).status).toBe(204);

    expect((await f.list(collaboratorHeaders)).status).toBe(404);
    expect((await f.revoke(leadHeaders, f.collaborator.id)).status).toBe(404);
    expect(await auditActions(f.collaborator.id)).toEqual(["COMPETITION_ORGANIZER_REVOKED:LEAD"]);
  });
});

describe("Lời mời qua email", () => {
  async function invited(role = "COLLABORATOR") {
    const f = await setup();
    const leadHeaders = await loginAs(f.lead);
    const result = await f.invite(leadHeaders, f.outsider.email.toLowerCase(), role);
    expect(result).toMatchObject({ status: 201, body: { kind: "COMPETITION_STAFF", role } });
    const invitationId = String(result.body?.invitationId);
    return { ...f, leadHeaders, invitationId, token: await issueToken(invitationId) };
  }

  it("nhận một lần, vào đúng cuộc thi, không vào đơn vị; lần hai bị từ chối", async () => {
    const f = await invited("LEAD");
    const headers = await loginAs(f.outsider);

    expect((await accept(headers, f.token)).status).toBe(200);
    expect(await accept(headers, f.token)).toMatchObject({
      body: { errorCode: "INVITATION_INVALID" },
    });

    expect(await roleOf(f.competitionId, f.outsider.id)).toEqual({ role: "LEAD", revokedAt: null });
    expect(await prisma.organizerMember.count({ where: { userId: f.outsider.id } })).toBe(0);
    expect((await f.list(headers)).body).toMatchObject({ canManage: true });
    expect(await auditActions(f.outsider.id)).toEqual(["COMPETITION_ORGANIZER_JOINED:LEAD"]);
    expect(await auditActions(f.invitationId)).toEqual(["COMPETITION_ORGANIZER_INVITED:LEAD"]);
  });

  it("tạo đúng một sự kiện gửi thư và nhật ký không chứa email", async () => {
    const f = await invited();
    const events = await prisma.outboxEvent.findMany({ where: { aggregateId: f.invitationId } });
    expect(events.map(({ eventType, payload }) => ({ eventType, payload }))).toEqual([
      {
        eventType: "SEND_COMPETITION_STAFF_INVITATION",
        payload: { invitationId: f.invitationId },
      },
    ]);
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { targetId: f.invitationId } });
    expect(JSON.stringify(audit.afterData)).not.toContain("@");
  });

  it("tài khoản có email khác không nhận được", async () => {
    const f = await invited();
    const result = await accept(await loginAs(f.unitMember), f.token);
    expect(result.body).toMatchObject({ errorCode: "INVITATION_INVALID" });
    expect(await roleOf(f.competitionId, f.unitMember.id)).toBeNull();
  });

  it("quá 7 ngày thì hết hạn", async () => {
    const f = await invited();
    clock = new Date(NOW.getTime() + 7 * DAY_MS);
    const result = await accept(await loginAs(f.outsider), f.token);
    expect(result.body).toMatchObject({ errorCode: "INVITATION_INVALID" });
    expect(await roleOf(f.competitionId, f.outsider.id)).toBeNull();
  });

  it("hai yêu cầu nhận cùng lúc chỉ một yêu cầu thành công", async () => {
    const f = await invited();
    const headers = await loginAs(f.outsider);
    const results = await Promise.all([accept(headers, f.token), accept(headers, f.token)]);
    expect(results.filter(({ status }) => status === 200)).toHaveLength(1);
  });

  it("người từng bị thu hồi được mời lại thì có vai trò mới", async () => {
    const f = await invited();
    await prisma.competitionOrganizer.create({
      data: {
        competitionId: f.competitionId,
        userId: f.outsider.id,
        role: "LEAD",
        revokedAt: NOW,
      },
    });
    expect((await accept(await loginAs(f.outsider), f.token)).status).toBe(200);
    expect(await roleOf(f.competitionId, f.outsider.id)).toEqual({
      role: "COLLABORATOR",
      revokedAt: null,
    });
  });

  it("gửi lại trong 60 giây bị chặn; sau đó lời mời cũ mất hiệu lực", async () => {
    const f = await invited();
    const email = f.outsider.email.toLowerCase();
    expect((await f.invite(f.leadHeaders, email)).status).toBe(409);

    clock = new Date(NOW.getTime() + 61_000);
    expect((await f.invite(f.leadHeaders, email)).status).toBe(201);
    const result = await accept(await loginAs(f.outsider), f.token);
    expect(result.body).toMatchObject({ errorCode: "INVITATION_INVALID" });
  });

  it("không mời người đang ở Ban Tổ Chức của cuộc thi", async () => {
    const f = await setup();
    const result = await f.invite(await loginAs(f.lead), f.collaborator.email.toLowerCase());
    expect(result).toMatchObject({ status: 409, body: { errorCode: "CONFLICT" } });
  });
});
