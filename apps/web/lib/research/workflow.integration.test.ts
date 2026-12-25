import { randomUUID } from "node:crypto";
import { notifyPayloadSchema } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { lockAccount } from "@/lib/auth/account-lock";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import { defaultResearchDeps } from "./deps";
import { updateDraftRoute } from "./handlers";
import { listResearchAdvisorsRoute, listResearchUnitsRoute } from "./lookups";
import { advisorDecisionRoute, submitResearchProjectRoute } from "./workflow";

let db: IsolatedTestDatabase;
let factory: TestFactories;
const deps = { ...defaultResearchDeps, prisma: () => db.prisma };
const PATCH_DRAFT = updateDraftRoute(deps);
const SUBMIT = submitResearchProjectRoute(deps);
const ADVISOR_DECISION = advisorDecisionRoute(deps);
const LIST_UNITS = listResearchUnitsRoute(deps);
const LIST_ADVISORS = listResearchAdvisorsRoute(deps);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t155");
  factory = createTestFactories(db.prisma);
});
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

const baseUrl = "http://localhost/api/v1/research-projects";

async function login(user: { id: string; systemRole: string }) {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t155",
    now: new Date(),
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

async function createStudent(universityId?: string) {
  const uni = universityId ?? (await factory.university()).id;
  return factory.user({
    universityId: uni,
    studentCode: `102${Math.floor(Math.random() * 1_000_000)}`,
  });
}

function submitReq(headers: HeadersInit, id: string, route = SUBMIT, correlationId?: string) {
  const reqHeaders = new Headers(headers);
  if (correlationId) reqHeaders.set("x-correlation-id", correlationId);
  return route(new Request(`${baseUrl}/${id}/submit`, { method: "POST", headers: reqHeaders }), {
    params: Promise.resolve({ id }),
  });
}

function decideReq(headers: HeadersInit, id: string, body: unknown, route = ADVISOR_DECISION) {
  return route(
    new Request(`${baseUrl}/${id}/advisor-decision`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

function patchDraftReq(headers: HeadersInit, id: string, body: unknown, route = PATCH_DRAFT) {
  return route(
    new Request(`${baseUrl}/${id}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
}

function getUnitsReq(headers: HeadersInit, query = "", route = LIST_UNITS) {
  return route(new Request(`${baseUrl}/units${query}`, { method: "GET", headers }));
}

function getAdvisorsReq(headers: HeadersInit, query = "", route = LIST_ADVISORS) {
  return route(new Request(`${baseUrl}/advisors${query}`, { method: "GET", headers }));
}

async function expectError(response: Response, status: number, errorCode: string) {
  expect(response.status).toBe(status);
  const body = (await response.json()) as {
    statusCode: number;
    errorCode: string;
    hint: string;
    correlationId: string;
    details?: { fields?: { location: string; field: string; message: string }[] };
  };
  expect(body.hint).toMatch(/\S/);
  expect(body).toMatchObject({
    statusCode: status,
    errorCode,
    correlationId: response.headers.get("x-correlation-id"),
  });
  return body;
}

/** Loại thông báo và người nhận đã ghi cho đề tài, xếp theo loại. */
async function noticesOf(projectId: string) {
  const events = await db.prisma.outboxEvent.findMany({ where: { aggregateId: projectId } });
  return events
    .map((event) => notifyPayloadSchema.parse(event.payload))
    .map(({ type, recipientIds }) => ({ type, recipientIds }))
    .sort((a, b) => a.type.localeCompare(b.type));
}

const countNotices = (projectId: string, type: string) =>
  db.prisma.outboxEvent.count({
    where: { aggregateId: projectId, payload: { path: ["type"], equals: type } },
  });

async function readyProjectFixture(status: string = "DRAFT") {
  const university = await factory.university();
  const lead = await createStudent(university.id);
  const advisor = await factory.user({
    systemRole: "STAFF",
    universityId: university.id,
    fullName: "TS. Nguyễn Hướng Dẫn",
  });
  const unit = await factory.organizerUnit({
    universityId: university.id,
    status: "APPROVED",
    name: "Khoa Công nghệ thông tin",
  });
  const project = await db.prisma.researchProject.create({
    data: {
      leadId: lead.id,
      advisorId: advisor.id,
      unitId: unit.id,
      title: "Hệ thống quan trắc chất lượng nước",
      summary: "Đo pH và độ đục theo thời gian thực",
      question: "Cảm biến giá rẻ đạt sai số bao nhiêu?",
      objective: "Sai số dưới 5% trong 30 ngày",
      method: "So sánh đối chứng với thiết bị chuẩn tại phòng thí nghiệm",
      status,
    },
  });
  return {
    university,
    lead,
    advisor,
    unit,
    project,
    leadHeaders: await login(lead),
    advisorHeaders: await login(advisor),
  };
}

describe("API-139 · Gửi thuyết minh (R03, QT14)", () => {
  it("gửi thuyết minh hợp lệ chuyển DRAFT → AWAITING_ADVISOR, giữ nguyên nội dung", async () => {
    const { project, leadHeaders } = await readyProjectFixture("DRAFT");
    const response = await submitReq(leadHeaders, project.id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "AWAITING_ADVISOR",
      expiredInvitations: 0,
    });

    const saved = await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } });
    expect(saved).toMatchObject({
      status: "AWAITING_ADVISOR",
      title: project.title,
      summary: project.summary,
      question: project.question,
      objective: project.objective,
      method: project.method,
      advisorId: project.advisorId,
      unitId: project.unitId,
    });
    expect(await noticesOf(project.id)).toEqual([
      { type: "RESEARCH_TO_ADVISOR", recipientIds: [project.advisorId] },
    ]);
  });

  it("NCKH-TC-05: hết hiệu lực đúng 2 lời mời PENDING, giữ ACCEPTED/DECLINED và ghi 2 Outbox cùng giao dịch", async () => {
    const { project, leadHeaders } = await readyProjectFixture("DRAFT");
    const [b, c, acceptedUser, declinedUser] = await Promise.all([
      createStudent(),
      createStudent(),
      createStudent(),
      createStudent(),
    ]);
    await db.prisma.researchMember.createMany({
      data: [
        { projectId: project.id, userId: b.id, status: "PENDING" },
        { projectId: project.id, userId: c.id, status: "PENDING" },
        { projectId: project.id, userId: acceptedUser.id, status: "ACCEPTED" },
        { projectId: project.id, userId: declinedUser.id, status: "DECLINED" },
      ],
    });

    const correlationId = randomUUID();
    const response = await submitReq(leadHeaders, project.id, SUBMIT, correlationId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "AWAITING_ADVISOR",
      expiredInvitations: 2,
    });

    const members = await db.prisma.researchMember.findMany({
      where: { projectId: project.id },
      select: { userId: true, status: true },
    });
    const byUser = new Map(members.map((m) => [m.userId, m.status]));
    expect(byUser.get(b.id)).toBe("EXPIRED");
    expect(byUser.get(c.id)).toBe("EXPIRED");
    expect(byUser.get(acceptedUser.id)).toBe("ACCEPTED");
    expect(byUser.get(declinedUser.id)).toBe("DECLINED");

    expect(await countNotices(project.id, "RESEARCH_TO_ADVISOR")).toBe(1);
    const events = await db.prisma.outboxEvent.findMany({
      where: {
        aggregateId: project.id,
        payload: { path: ["type"], equals: "RESEARCH_INVITATION_EXPIRED" },
      },
      orderBy: { idempotencyKey: "asc" },
    });
    expect(events).toHaveLength(2);
    const notifiedRecipients = new Set<string>();
    for (const event of events) {
      expect(event.aggregateType).toBe("RESEARCH_PROJECT");
      expect(event.eventType).toBe("NOTIFY");
      expect(event.status).toBe("PENDING");
      expect(event.correlationId).toBe(correlationId);
      const parsed = notifyPayloadSchema.parse(event.payload);
      expect(parsed.type).toBe("RESEARCH_INVITATION_EXPIRED");
      expect(parsed.eventGroup).toBe("ROLE_EVENTS");
      expect(parsed.linkPath).toBe("/research");
      expect(parsed.recipientIds).toHaveLength(1);
      notifiedRecipients.add(parsed.recipientIds[0]!);
    }
    expect(notifiedRecipients).toEqual(new Set([b.id, c.id]));
  });

  it("NCKH-TC-07: báo đủ 3 lỗi question trắng, advisorId thiếu, unitId chưa duyệt và giữ nguyên DRAFT + lời mời PENDING", async () => {
    const lead = await createStudent();
    const pendingUnit = await factory.organizerUnit({ status: "PENDING" });
    const invitee = await createStudent();
    const project = await db.prisma.researchProject.create({
      data: {
        leadId: lead.id,
        advisorId: null,
        unitId: pendingUnit.id,
        title: "Đề tài thiếu",
        summary: "Tóm tắt",
        question: "   \t\n ",
        objective: "Mục tiêu",
        method: "Phương pháp",
        status: "DRAFT",
      },
    });
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: invitee.id, status: "PENDING" },
    });

    const body = await expectError(
      await submitReq(await login(lead), project.id),
      400,
      "VALIDATION_ERROR",
    );
    expect(body.details?.fields?.map((f) => f.field)).toEqual(["question", "advisorId", "unitId"]);

    const saved = await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } });
    expect(saved.status).toBe("DRAFT");
    const member = await db.prisma.researchMember.findUniqueOrThrow({
      where: { projectId_userId: { projectId: project.id, userId: invitee.id } },
    });
    expect(member.status).toBe("PENDING");
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: project.id } })).toBe(0);
  });

  it("chặn GVHD bị khóa/còn hạn chế ẩn danh và cho phép GVHD hết hạn ANON_RESTRICTED", async () => {
    const { project, leadHeaders, advisor } = await readyProjectFixture("DRAFT");

    await db.prisma.user.update({
      where: { id: advisor.id },
      data: { accountStatus: "SUSPENDED" },
    });
    const suspendedErr = await expectError(
      await submitReq(leadHeaders, project.id),
      400,
      "VALIDATION_ERROR",
    );
    expect(suspendedErr.details?.fields?.map((f) => f.field)).toEqual(["advisorId"]);

    await db.prisma.user.update({
      where: { id: advisor.id },
      data: {
        accountStatus: "ANON_RESTRICTED",
        anonRestrictedUntil: new Date(Date.now() + 60_000),
      },
    });
    const restrictedErr = await expectError(
      await submitReq(leadHeaders, project.id),
      400,
      "VALIDATION_ERROR",
    );
    expect(restrictedErr.details?.fields?.map((f) => f.field)).toEqual(["advisorId"]);

    await db.prisma.user.update({
      where: { id: advisor.id },
      data: { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: new Date(Date.now() - 1_000) },
    });
    const ok = await submitReq(leadHeaders, project.id);
    expect(ok.status).toBe(200);
  });

  it("kiểm quyền chủ nhiệm, tài khoản, CSRF và trạng thái nguồn khác DRAFT", async () => {
    const { project, lead, advisor, leadHeaders, advisorHeaders } =
      await readyProjectFixture("DRAFT");
    const outsider = await createStudent();
    const member = await createStudent();
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: member.id, status: "ACCEPTED" },
    });

    await expectError(await submitReq({}, project.id), 401, "UNAUTHENTICATED");
    await expectError(
      await submitReq({ cookie: leadHeaders.cookie }, project.id),
      403,
      "CSRF_INVALID",
    );
    await expectError(await submitReq(await login(outsider), project.id), 404, "NOT_FOUND");
    await expectError(await submitReq(await login(member), project.id), 404, "NOT_FOUND");
    await expectError(await submitReq(advisorHeaders, project.id), 404, "NOT_FOUND");
    await expectError(await submitReq(leadHeaders, randomUUID()), 404, "NOT_FOUND");

    // Chủ nhiệm bị khóa tài khoản
    await db.prisma.user.update({ where: { id: lead.id }, data: { accountStatus: "SUSPENDED" } });
    await expectError(await submitReq(leadHeaders, project.id), 403, "ACCOUNT_SUSPENDED");
    await db.prisma.user.update({
      where: { id: lead.id },
      data: { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: null },
    });
    await expectError(await submitReq(leadHeaders, project.id), 403, "ANON_RESTRICTED");
    await db.prisma.user.update({ where: { id: lead.id }, data: { accountStatus: "ACTIVE" } });

    // Trạng thái nguồn khác DRAFT phải trả 409 CONFLICT
    for (const nonDraft of [
      "AWAITING_ADVISOR",
      "AWAITING_UNIT",
      "ACTIVE",
      "AWAITING_ACCEPTANCE",
      "CLOSED",
    ]) {
      await db.prisma.researchProject.update({
        where: { id: project.id },
        data: { status: nonDraft },
      });
      await expectError(await submitReq(leadHeaders, project.id), 409, "CONFLICT");
    }

    expect(advisor.id).toBeTruthy();
  });

  it("hoàn tác toàn bộ giao dịch nếu ghi Outbox thất bại", async () => {
    const { project, leadHeaders } = await readyProjectFixture("DRAFT");
    const invitee = await createStudent();
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: invitee.id, status: "PENDING" },
    });

    const failingPrisma = new Proxy(db.prisma, {
      get(target, prop, receiver): unknown {
        if (prop === "$transaction") {
          return (fn: (tx: unknown) => Promise<unknown>, opts: unknown) =>
            target.$transaction(
              async (tx) => {
                const wrappedTx = new Proxy(tx, {
                  get(txTarget, txProp, txReceiver): unknown {
                    if (txProp === "outboxEvent") {
                      return {
                        upsert: () => Promise.reject(new Error("Simulated outbox write failure")),
                      };
                    }
                    return Reflect.get(txTarget, txProp, txReceiver) as unknown;
                  },
                });
                return fn(wrappedTx);
              },
              opts as Parameters<typeof target.$transaction>[1],
            );
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });

    const failingSubmit = submitResearchProjectRoute({ ...deps, prisma: () => failingPrisma });
    await expectError(
      await submitReq(leadHeaders, project.id, failingSubmit),
      500,
      "INTERNAL_ERROR",
    );

    const saved = await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } });
    expect(saved.status).toBe("DRAFT");
    const member = await db.prisma.researchMember.findUniqueOrThrow({
      where: { projectId_userId: { projectId: project.id, userId: invitee.id } },
    });
    expect(member.status).toBe("PENDING");
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: project.id } })).toBe(0);
  });
});

describe("API-140 · GVHD xác nhận hướng dẫn / trả bản nháp (R04, QT14)", () => {
  it("báo cho nhóm và cán bộ đơn vị khi GVHD đồng ý, chỉ báo nhóm khi trả lại", async () => {
    const { project, unit, lead, advisorHeaders } = await readyProjectFixture("AWAITING_ADVISOR");
    const [accepted, pending, officer, revoked] = await Promise.all([
      createStudent(),
      createStudent(),
      factory.user({ systemRole: "STAFF" }),
      factory.user({ systemRole: "STAFF" }),
    ]);
    await db.prisma.researchMember.createMany({
      data: [
        { projectId: project.id, userId: accepted.id, status: "ACCEPTED" },
        { projectId: project.id, userId: pending.id, status: "DECLINED" },
      ],
    });
    // Cộng sự kiêm cán bộ đơn vị nhận với tư cách nhóm, không nhận lời nhắc duyệt.
    await db.prisma.organizerMember.createMany({
      data: [
        { organizerUnitId: unit.id, userId: officer.id, role: "LEAD" },
        { organizerUnitId: unit.id, userId: accepted.id, role: "COLLABORATOR" },
        { organizerUnitId: unit.id, userId: revoked.id, role: "LEAD", revokedAt: new Date() },
      ],
    });
    const team = [lead.id, accepted.id].sort();

    expect((await decideReq(advisorHeaders, project.id, { accept: true })).status).toBe(200);
    expect(await noticesOf(project.id)).toEqual([
      { type: "RESEARCH_ADVISOR_ACCEPTED", recipientIds: team },
      { type: "RESEARCH_TO_UNIT", recipientIds: [officer.id] },
    ]);

    await db.prisma.outboxEvent.deleteMany();
    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: { status: "AWAITING_ADVISOR" },
    });
    const reason = "Thiếu phương pháp đối chứng";
    expect((await decideReq(advisorHeaders, project.id, { accept: false, reason })).status).toBe(
      200,
    );
    expect(await noticesOf(project.id)).toEqual([
      { type: "RESEARCH_ADVISOR_RETURNED", recipientIds: team },
    ]);
    const [event] = await db.prisma.outboxEvent.findMany();
    expect(JSON.stringify(event?.payload)).not.toContain(reason);
  });

  it("GVHD đồng ý chuyển AWAITING_ADVISOR → AWAITING_UNIT và ghi 1 dòng research_decisions", async () => {
    const { project, advisor, advisorHeaders } = await readyProjectFixture("AWAITING_ADVISOR");
    const response = await decideReq(advisorHeaders, project.id, {
      accept: true,
      reason: "   ",
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      id: string;
      status: string;
      decision: {
        id: string;
        stage: string;
        approved: boolean;
        reason: string | null;
        actorId: string;
        createdAt: string;
      };
      updatedAt: string;
    };
    expect(payload).toMatchObject({
      id: project.id,
      status: "AWAITING_UNIT",
      decision: {
        stage: "ADVISOR",
        approved: true,
        reason: null,
        actorId: advisor.id,
      },
    });

    const saved = await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } });
    expect(saved.status).toBe("AWAITING_UNIT");
    const decisions = await db.prisma.researchDecision.findMany({
      where: { projectId: project.id },
    });
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({
      id: payload.decision.id,
      actorId: advisor.id,
      stage: "ADVISOR",
      approved: true,
      reason: null,
    });
  });

  it("GVHD trả bản nháp chuyển AWAITING_ADVISOR → DRAFT, lưu lý do và bảo toàn toàn bộ thuyết minh", async () => {
    const { project, advisor, advisorHeaders } = await readyProjectFixture("AWAITING_ADVISOR");
    const response = await decideReq(advisorHeaders, project.id, {
      accept: false,
      reason: "  Cần bổ sung thiết kế đối chứng phòng thí nghiệm  ",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: project.id,
      status: "DRAFT",
      decision: {
        stage: "ADVISOR",
        approved: false,
        reason: "Cần bổ sung thiết kế đối chứng phòng thí nghiệm",
        actorId: advisor.id,
      },
    });

    const saved = await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } });
    expect(saved).toMatchObject({
      status: "DRAFT",
      title: project.title,
      summary: project.summary,
      question: project.question,
      objective: project.objective,
      method: project.method,
      advisorId: project.advisorId,
      unitId: project.unitId,
    });
  });

  it("NCKH-TC-08(a) và thứ tự kiểm phạm vi trước đầu vào: GVHD khác, chủ nhiệm và đề tài chưa gửi nhận 404", async () => {
    const { project, leadHeaders, advisorHeaders } = await readyProjectFixture("DRAFT");
    const otherStaff = await factory.user({ systemRole: "STAFF" });

    // Đề tài DRAFT chưa từng gửi: ngay cả GVHD được chọn vẫn là người ngoài -> 404 dù body sai
    await expectError(
      await decideReq(advisorHeaders, project.id, { accept: false }),
      404,
      "NOT_FOUND",
    );

    // Sau khi gửi: GVHD khác, chủ nhiệm, ADMIN đều nhận 404 kể cả body thiếu reason
    await expect(submitReq(leadHeaders, project.id)).resolves.toHaveProperty("status", 200);
    await expectError(
      await decideReq(await login(otherStaff), project.id, { accept: false }),
      404,
      "NOT_FOUND",
    );
    await expectError(
      await decideReq(leadHeaders, project.id, { accept: false }),
      404,
      "NOT_FOUND",
    );
    const admin = await factory.user({ systemRole: "ADMIN" });
    await expectError(
      await decideReq(await login(admin), project.id, { accept: true }),
      404,
      "NOT_FOUND",
    );

    // Đúng GVHD nhưng thiếu reason -> 400 VALIDATION_ERROR
    const missingReason = await expectError(
      await decideReq(advisorHeaders, project.id, { accept: false, reason: "   " }),
      400,
      "VALIDATION_ERROR",
    );
    expect(missingReason.details?.fields?.map((f) => f.field)).toEqual(["reason"]);
    expect(await db.prisma.researchDecision.count({ where: { projectId: project.id } })).toBe(0);
  });

  it("chặn đồng ý khi đơn vị không còn APPROVED (409), nhưng vẫn cho trả về DRAFT để chủ nhiệm đổi đơn vị", async () => {
    const { project, unit, advisorHeaders } = await readyProjectFixture("AWAITING_ADVISOR");
    await db.prisma.organizerUnit.update({
      where: { id: unit.id },
      data: { status: "REJECTED", reviewNote: "Đơn vị không còn hoạt động" },
    });

    await expectError(
      await decideReq(advisorHeaders, project.id, { accept: true }),
      409,
      "CONFLICT",
    );
    expect(await db.prisma.researchDecision.count({ where: { projectId: project.id } })).toBe(0);

    const returned = await decideReq(advisorHeaders, project.id, {
      accept: false,
      reason: "Đơn vị chủ trì cũ không còn hiệu lực, vui lòng chọn đơn vị khác.",
    });
    expect(returned.status).toBe(200);
    expect(((await returned.json()) as { status: string }).status).toBe("DRAFT");
  });

  it("đơn vị chỉ có GVHD làm cán bộ: chặn ở bước gửi và bước đồng ý, thêm cán bộ khác thì qua", async () => {
    const { advisor, unit, project, leadHeaders, advisorHeaders } = await readyProjectFixture();
    await db.prisma.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: advisor.id, role: "LEAD" },
    });
    const blocked = await expectError(
      await submitReq(leadHeaders, project.id),
      400,
      "VALIDATION_ERROR",
    );
    expect(blocked.details?.fields?.map(({ field }) => field)).toEqual(["unitId"]);

    await db.prisma.researchProject.update({
      where: { id: project.id },
      data: { status: "AWAITING_ADVISOR" },
    });
    await expectError(
      await decideReq(advisorHeaders, project.id, { accept: true }),
      409,
      "CONFLICT",
    );

    const officer = await factory.user({ systemRole: "STAFF" });
    await db.prisma.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: officer.id, role: "COLLABORATOR" },
    });
    expect((await decideReq(advisorHeaders, project.id, { accept: true })).status).toBe(200);
    // Chỉ báo cán bộ xử lý được, không báo GVHD với tư cách cán bộ.
    const toUnit = (await noticesOf(project.id)).find(({ type }) => type === "RESEARCH_TO_UNIT");
    expect(toUnit?.recipientIds).toEqual([officer.id]);
  });

  it("NCKH-TC-09: trả về → sửa & gửi lại → đồng ý → đơn vị trả về → gửi lại luôn về AWAITING_ADVISOR và giữ đủ lịch sử", async () => {
    const { project, leadHeaders, advisor, advisorHeaders } = await readyProjectFixture("DRAFT");
    const invitee = await createStudent();
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: invitee.id, status: "PENDING" },
    });

    // Vòng 1: gửi -> lời mời hết hiệu lực (round 0) -> GVHD trả về
    expect((await submitReq(leadHeaders, project.id)).status).toBe(200);
    expect(
      (
        await decideReq(advisorHeaders, project.id, {
          accept: false,
          reason: "Làm rõ câu hỏi nghiên cứu",
        })
      ).status,
    ).toBe(200);

    // Sau khi đã có lịch sử quyết định, GVHD vẫn thuộc phạm vi nên gọi lại lúc DRAFT trả 409 (không phải 404)
    await expectError(
      await decideReq(advisorHeaders, project.id, { accept: true }),
      409,
      "CONFLICT",
    );

    // Chủ nhiệm sửa bản nháp, mời lại cộng sự (cập nhật dòng cũ về PENDING) và gửi lại (round 1)
    expect(
      (
        await patchDraftReq(leadHeaders, project.id, {
          question: "Câu hỏi nghiên cứu đã chỉnh sửa chi tiết",
        })
      ).status,
    ).toBe(200);
    await db.prisma.researchMember.update({
      where: { projectId_userId: { projectId: project.id, userId: invitee.id } },
      data: { status: "PENDING" },
    });
    const resubmit1 = await submitReq(leadHeaders, project.id);
    expect(resubmit1.status).toBe(200);
    expect(await resubmit1.json()).toEqual({ status: "AWAITING_ADVISOR", expiredInvitations: 1 });
    // Mỗi vòng gửi có sự kiện riêng, không bị khóa chống trùng đè nhau.
    expect(await countNotices(project.id, "RESEARCH_INVITATION_EXPIRED")).toBe(2);
    expect(await countNotices(project.id, "RESEARCH_TO_ADVISOR")).toBe(2);

    // Vòng 2: GVHD đồng ý -> AWAITING_UNIT
    const accepted = await decideReq(advisorHeaders, project.id, {
      accept: true,
      reason: "Thuyết minh đạt yêu cầu",
    });
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as { status: string }).status).toBe("AWAITING_UNIT");

    // Mô phỏng đơn vị trả về DRAFT (T-156)
    const unitOfficer = await factory.user({ systemRole: "STAFF" });
    await db.prisma.$transaction([
      db.prisma.researchProject.update({ where: { id: project.id }, data: { status: "DRAFT" } }),
      db.prisma.researchDecision.create({
        data: {
          projectId: project.id,
          actorId: unitOfficer.id,
          stage: "UNIT",
          approved: false,
          reason: "Bổ sung kế hoạch tiến độ",
        },
      }),
    ]);

    // Lần gửi cuối phải quay lại AWAITING_ADVISOR, không nhảy thẳng lên AWAITING_UNIT
    const resubmit2 = await submitReq(leadHeaders, project.id);
    expect(resubmit2.status).toBe(200);
    expect(await resubmit2.json()).toEqual({ status: "AWAITING_ADVISOR", expiredInvitations: 0 });

    const history = await db.prisma.researchDecision.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "asc" },
    });
    expect(history).toHaveLength(3);
    expect(history.map((d) => [d.stage, d.approved, d.reason])).toEqual([
      ["ADVISOR", false, "Làm rõ câu hỏi nghiên cứu"],
      ["ADVISOR", true, "Thuyết minh đạt yêu cầu"],
      ["UNIT", false, "Bổ sung kế hoạch tiến độ"],
    ]);
    expect(history[0]?.actorId).toBe(advisor.id);
  });

  it("hoàn tác trạng thái đề tài nếu ghi research_decisions thất bại", async () => {
    const { project, advisorHeaders } = await readyProjectFixture("AWAITING_ADVISOR");
    const failingPrisma = new Proxy(db.prisma, {
      get(target, prop, receiver): unknown {
        if (prop === "$transaction") {
          return (fn: (tx: unknown) => Promise<unknown>, opts: unknown) =>
            target.$transaction(
              async (tx) => {
                const wrappedTx = new Proxy(tx, {
                  get(txTarget, txProp, txReceiver): unknown {
                    if (txProp === "researchDecision") {
                      return {
                        create: () =>
                          Promise.reject(new Error("Simulated decision insert failure")),
                      };
                    }
                    return Reflect.get(txTarget, txProp, txReceiver) as unknown;
                  },
                });
                return fn(wrappedTx);
              },
              opts as Parameters<typeof target.$transaction>[1],
            );
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });

    const failingRoute = advisorDecisionRoute({ ...deps, prisma: () => failingPrisma });
    await expectError(
      await decideReq(advisorHeaders, project.id, { accept: true }, failingRoute),
      500,
      "INTERNAL_ERROR",
    );

    const saved = await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } });
    expect(saved.status).toBe("AWAITING_ADVISOR");
    expect(await db.prisma.researchDecision.count({ where: { projectId: project.id } })).toBe(0);
  });
});

describe("Tranh chấp đồng thời trên PostgreSQL thật (T-153 ↔ T-155)", () => {
  it("hai yêu cầu API-139 song song: đúng 1 thành công (200) và 1 xung đột (409), không nhân đôi Outbox", async () => {
    const { project, leadHeaders } = await readyProjectFixture("DRAFT");
    const invitee = await createStudent();
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: invitee.id, status: "PENDING" },
    });

    const [r1, r2] = await Promise.all([
      submitReq(leadHeaders, project.id),
      submitReq(leadHeaders, project.id),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const okRes = r1.status === 200 ? r1 : r2;
    expect(await okRes.json()).toEqual({ status: "AWAITING_ADVISOR", expiredInvitations: 1 });
    expect(await countNotices(project.id, "RESEARCH_INVITATION_EXPIRED")).toBe(1);
    expect(await countNotices(project.id, "RESEARCH_TO_ADVISOR")).toBe(1);
  });

  it("API-136 (PATCH) và API-139 (submit) song song không deadlock và không ghi đè sau khi đã gửi", async () => {
    const { project, leadHeaders } = await readyProjectFixture("DRAFT");

    const [patchRes, submitRes] = await Promise.all([
      patchDraftReq(leadHeaders, project.id, { title: "Tiêu đề sửa song song" }),
      submitReq(leadHeaders, project.id),
    ]);

    expect(submitRes.status).toBe(200);
    expect([200, 409]).toContain(patchRes.status);

    const saved = await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } });
    expect(saved.status).toBe("AWAITING_ADVISOR");
    if (patchRes.status === 409) {
      expect(saved.title).toBe(project.title);
    } else {
      expect(saved.title).toBe("Tiêu đề sửa song song");
    }
  });

  it("hai yêu cầu API-140 song song (đồng ý vs trả về): đúng 1 thắng (200), 1 nhận 409 và chỉ 1 dòng quyết định", async () => {
    const { project, advisorHeaders } = await readyProjectFixture("AWAITING_ADVISOR");

    const [acceptRes, rejectRes] = await Promise.all([
      decideReq(advisorHeaders, project.id, { accept: true }),
      decideReq(advisorHeaders, project.id, { accept: false, reason: "Yêu cầu bổ sung" }),
    ]);

    const statuses = [acceptRes.status, rejectRes.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const decisions = await db.prisma.researchDecision.findMany({
      where: { projectId: project.id },
    });
    expect(decisions).toHaveLength(1);
    const saved = await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } });
    expect(saved.status).toBe(decisions[0]!.approved ? "AWAITING_UNIT" : "DRAFT");
  });

  it("khóa tài khoản GVHD song song với API-140 không cho ghi quyết định", async () => {
    const { project, advisor, advisorHeaders } = await readyProjectFixture("AWAITING_ADVISOR");

    let releaseLock!: () => void;
    const locked = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    let acquired!: () => void;
    const isLocked = new Promise<void>((resolve) => {
      acquired = resolve;
    });

    const blocker = db.prisma.$transaction(async (tx) => {
      await lockUserIdentityForUpdate(tx, advisor.id);
      acquired();
      await locked;
    });
    await isLocked;

    const decisionPromise = decideReq(advisorHeaders, project.id, { accept: true });
    // Đợi request qua bước requireSession rồi khóa tài khoản ngay khi nhả khóa danh tính
    await new Promise((resolve) => setTimeout(resolve, 100));
    releaseLock();
    await blocker;
    await lockAccount(db.prisma, advisor.id, new Date());

    const res = await decisionPromise;
    // Hoặc quyết định kịp chạy trước lockAccount (200) hoặc bị chặn sau lockAccount (401/403).
    expect([200, 401, 403]).toContain(res.status);
    if (res.status !== 200) {
      const saved = await db.prisma.researchProject.findUniqueOrThrow({
        where: { id: project.id },
      });
      expect(saved.status).toBe("AWAITING_ADVISOR");
      expect(await db.prisma.researchDecision.count({ where: { projectId: project.id } })).toBe(0);
    }
  });

  it("tương thích T-154 (API-138): chấp nhận lời mời song song với API-139 không deadlock và không ghi đè ACCEPTED", async () => {
    const { project, leadHeaders } = await readyProjectFixture("DRAFT");
    const invitee = await createStudent();
    const invite = await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: invitee.id, status: "PENDING" },
    });

    // Mô phỏng hợp đồng khóa khuyến nghị cho T-154 API-138: khóa đề tài FOR SHARE trước khi cập nhật lời mời.
    const acceptInvite = db.prisma.$transaction(async (tx) => {
      const [lockedProject] = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM research_projects WHERE id = ${project.id}::uuid FOR SHARE`;
      if (lockedProject?.status !== "DRAFT") return "CONFLICT" as const;
      const updated = await tx.researchMember.updateMany({
        where: { id: invite.id, projectId: project.id, userId: invitee.id, status: "PENDING" },
        data: { status: "ACCEPTED", updatedAt: new Date() },
      });
      return updated.count === 1 ? ("ACCEPTED" as const) : ("CONFLICT" as const);
    });

    const [acceptResult, submitRes] = await Promise.all([
      acceptInvite,
      submitReq(leadHeaders, project.id),
    ]);

    expect(submitRes.status).toBe(200);
    const submitBody = (await submitRes.json()) as { status: string; expiredInvitations: number };
    expect(submitBody.status).toBe("AWAITING_ADVISOR");

    const finalMember = await db.prisma.researchMember.findUniqueOrThrow({
      where: { id: invite.id },
    });
    const outboxCount = await countNotices(project.id, "RESEARCH_INVITATION_EXPIRED");
    if (acceptResult === "ACCEPTED") {
      expect(finalMember.status).toBe("ACCEPTED");
      expect(submitBody.expiredInvitations).toBe(0);
      expect(outboxCount).toBe(0);
    } else {
      expect(finalMember.status).toBe("EXPIRED");
      expect(submitBody.expiredInvitations).toBe(1);
      expect(outboxCount).toBe(1);
    }
  });

  it("tương thích T-154 (API-137): mời cộng sự song song với API-139 không để sót lời mời PENDING sau khi gửi", async () => {
    const { project, lead, leadHeaders } = await readyProjectFixture("DRAFT");
    const candidate = await createStudent();

    // Mô phỏng hợp đồng khóa khuyến nghị cho T-154 API-137: danh tính chủ nhiệm → đề tài FOR NO KEY UPDATE → tạo lời mời.
    const sendInvite = db.prisma.$transaction(async (tx) => {
      await lockUserIdentityForUpdate(tx, lead.id);
      const [lockedProject] = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM research_projects
        WHERE id = ${project.id}::uuid AND lead_id = ${lead.id}::uuid
        FOR NO KEY UPDATE`;
      if (lockedProject?.status !== "DRAFT") return "CONFLICT" as const;
      await tx.researchMember.create({
        data: { projectId: project.id, userId: candidate.id, status: "PENDING" },
      });
      return "CREATED" as const;
    });

    const [inviteResult, submitRes] = await Promise.all([
      sendInvite,
      submitReq(leadHeaders, project.id),
    ]);

    expect(submitRes.status).toBe(200);
    const submitBody = (await submitRes.json()) as { status: string; expiredInvitations: number };
    expect(submitBody.status).toBe("AWAITING_ADVISOR");

    expect(
      await db.prisma.researchMember.count({
        where: { projectId: project.id, status: "PENDING" },
      }),
    ).toBe(0);
    const outboxCount = await countNotices(project.id, "RESEARCH_INVITATION_EXPIRED");
    if (inviteResult === "CREATED") {
      expect(submitBody.expiredInvitations).toBe(1);
      expect(outboxCount).toBe(1);
      const savedMember = await db.prisma.researchMember.findUniqueOrThrow({
        where: { projectId_userId: { projectId: project.id, userId: candidate.id } },
      });
      expect(savedMember.status).toBe("EXPIRED");
    } else {
      expect(submitBody.expiredInvitations).toBe(0);
      expect(outboxCount).toBe(0);
      expect(
        await db.prisma.researchMember.count({
          where: { projectId: project.id, userId: candidate.id },
        }),
      ).toBe(0);
    }
  });

  it("hết thời gian chờ khóa trả 503 SERVICE_NOT_READY và giữ nguyên trạng thái", async () => {
    const { project, leadHeaders } = await readyProjectFixture("DRAFT");
    const shortSubmit = submitResearchProjectRoute({ ...deps, lockTimeoutMs: 250 });

    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked!: () => void;
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });

    const holder = db.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM research_projects WHERE id = ${project.id}::uuid FOR UPDATE`;
      locked();
      await hold;
    });
    await ready;

    try {
      await expectError(
        await submitReq(leadHeaders, project.id, shortSubmit),
        503,
        "SERVICE_NOT_READY",
      );
    } finally {
      release();
      await holder;
    }

    const saved = await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } });
    expect(saved.status).toBe("DRAFT");
  });
});

describe("API-156 & API-157 · Tra cứu đơn vị chủ trì và GVHD", () => {
  it("API-156 chỉ trả đơn vị APPROVED, hỗ trợ lọc universityId/keyword và phân trang", async () => {
    const [u1, u2] = await Promise.all([factory.university(), factory.university()]);
    const approvedA = await factory.organizerUnit({
      universityId: u1.id,
      status: "APPROVED",
      unitType: "FACULTY",
      name: "Khoa Công nghệ thông tin",
    });
    const approvedB = await factory.organizerUnit({
      universityId: u2.id,
      status: "APPROVED",
      unitType: "CLUB",
      name: "CLB Đổi mới sáng tạo",
    });
    await factory.organizerUnit({
      universityId: u1.id,
      status: "PENDING",
      name: "Khoa Chờ duyệt",
    });
    await factory.organizerUnit({
      universityId: u1.id,
      status: "REJECTED",
      reviewNote: "Không đạt yêu cầu",
      name: "Khoa Bị từ chối",
    });

    // Chưa đăng nhập -> 401; tài khoản bị khóa -> 403
    await expectError(await getUnitsReq({}), 401, "UNAUTHENTICATED");
    const suspended = await factory.user({ accountStatus: "SUSPENDED" });
    await expectError(await getUnitsReq(await login(suspended)), 403, "ACCOUNT_SUSPENDED");

    // Sinh viên chưa có định danh trường vẫn gọi được API-156 (07-hop-dong-phan-quyen-nckh.md mục 4.3)
    const unverifiedStudent = await factory.user();
    const headers = await login(unverifiedStudent);

    const allRes = await getUnitsReq(headers);
    expect(allRes.status).toBe(200);
    const allBody = (await allRes.json()) as {
      data: Record<string, unknown>[];
      meta: { page: number; size: number; total: number; totalPages: number };
    };
    expect(allBody.meta).toEqual({ page: 1, size: 20, total: 2, totalPages: 1 });
    expect(allBody.data).toEqual([
      {
        unitId: approvedB.id,
        name: approvedB.name,
        unitType: "CLUB",
        universityId: u2.id,
      },
      {
        unitId: approvedA.id,
        name: approvedA.name,
        unitType: "FACULTY",
        universityId: u1.id,
      },
    ]);
    for (const item of allBody.data) {
      expect(Object.keys(item).sort()).toEqual(["name", "unitId", "unitType", "universityId"]);
    }

    const filteredRes = await getUnitsReq(
      headers,
      `?universityId=${u1.id}&keyword=${encodeURIComponent("công nghệ")}&page=1&size=1`,
    );
    expect(filteredRes.status).toBe(200);
    expect(await filteredRes.json()).toEqual({
      data: [
        {
          unitId: approvedA.id,
          name: approvedA.name,
          unitType: "FACULTY",
          universityId: u1.id,
        },
      ],
      meta: { page: 1, size: 1, total: 1, totalPages: 1 },
    });
  });

  it("API-157 chỉ trả STAFF đủ điều kiện (không trả email/PII, hỗ trợ lọc q theo tên và universityId)", async () => {
    const [u1, u2] = await Promise.all([factory.university(), factory.university()]);
    const activeStaff = await factory.user({
      systemRole: "STAFF",
      universityId: u1.id,
      fullName: "TS. Trần Minh Khoa",
      email: "secret-khoa@dut.udn.vn",
    });
    const expiredRestrictedStaff = await factory.user({
      systemRole: "STAFF",
      universityId: u2.id,
      fullName: "ThS. Lê Hồng Phúc",
      accountStatus: "ANON_RESTRICTED",
      anonRestrictedUntil: new Date(Date.now() - 10_000),
    });
    // Các tài khoản KHÔNG được phép xuất hiện
    await factory.user({
      systemRole: "STAFF",
      universityId: u1.id,
      fullName: "TS. Bị Khóa",
      accountStatus: "SUSPENDED",
    });
    await factory.user({
      systemRole: "STAFF",
      universityId: u1.id,
      fullName: "TS. Đang Hạn Chế",
      accountStatus: "ANON_RESTRICTED",
      anonRestrictedUntil: new Date(Date.now() + 60_000),
    });
    await factory.user({
      systemRole: "STAFF",
      universityId: u1.id,
      fullName: "TS. Đã Ẩn Danh",
      anonymizedAt: new Date(),
    });
    await factory.user({
      systemRole: "STUDENT",
      universityId: u1.id,
      fullName: "Sinh viên Minh Khoa",
    });
    await factory.user({
      systemRole: "ADMIN",
      universityId: u1.id,
      fullName: "Admin Minh Khoa",
    });

    const caller = await factory.user();
    const headers = await login(caller);

    const allRes = await getAdvisorsReq(headers);
    expect(allRes.status).toBe(200);
    const allBody = (await allRes.json()) as {
      data: Record<string, unknown>[];
      meta: { page: number; size: number; total: number; totalPages: number };
    };
    expect(allBody.meta).toEqual({ page: 1, size: 20, total: 2, totalPages: 1 });
    expect(allBody.data).toEqual([
      {
        userId: activeStaff.id,
        displayName: activeStaff.fullName,
        universityId: u1.id,
      },
      {
        userId: expiredRestrictedStaff.id,
        displayName: expiredRestrictedStaff.fullName,
        universityId: u2.id,
      },
    ]);
    for (const item of allBody.data) {
      expect(Object.keys(item).sort()).toEqual(["displayName", "universityId", "userId"]);
      expect(item).not.toHaveProperty("email");
    }

    // Không cho dò email qua tham số q
    const byEmailRes = await getAdvisorsReq(headers, "?q=secret-khoa");
    expect(byEmailRes.status).toBe(200);
    expect(((await byEmailRes.json()) as { data: unknown[] }).data).toEqual([]);

    // Lọc đúng theo tên và trường
    const byNameRes = await getAdvisorsReq(
      headers,
      `?q=${encodeURIComponent("minh khoa")}&universityId=${u1.id}`,
    );
    expect(byNameRes.status).toBe(200);
    expect(((await byNameRes.json()) as { data: unknown[] }).data).toEqual([
      {
        userId: activeStaff.id,
        displayName: activeStaff.fullName,
        universityId: u1.id,
      },
    ]);
  });
});

describe("Giới hạn số đề tài của GVHD (QT14, QĐ 3226/QĐ-ĐHĐN)", () => {
  /** Thêm đề tài khác cùng GVHD ở từng trạng thái. */
  async function advisingProjects(
    fixture: Awaited<ReturnType<typeof readyProjectFixture>>,
    statuses: readonly string[],
  ) {
    const created = [];
    for (const status of statuses) {
      const { title, summary, question, objective, method, advisorId, unitId } = fixture.project;
      const lead = await createStudent(fixture.university.id);
      created.push(
        await db.prisma.researchProject.create({
          data: {
            leadId: lead.id,
            advisorId,
            unitId,
            title,
            summary,
            question,
            objective,
            method,
            status,
          },
        }),
      );
    }
    return created;
  }

  it("API-139 báo lỗi ở advisorId và giữ DRAFT khi GVHD đã đủ 2 đề tài", async () => {
    const fixture = await readyProjectFixture("DRAFT");
    await advisingProjects(fixture, ["AWAITING_UNIT", "AWAITING_ACCEPTANCE"]);

    const response = await submitReq(fixture.leadHeaders, fixture.project.id);

    const body = await expectError(response, 400, "VALIDATION_ERROR");
    expect(body.details?.fields?.map((item) => item.field)).toEqual(["advisorId"]);
    const saved = await db.prisma.researchProject.findUniqueOrThrow({
      where: { id: fixture.project.id },
    });
    expect(saved.status).toBe("DRAFT");
  });

  it("không tính đề tài nháp, chờ GVHD hoặc đã đóng", async () => {
    const fixture = await readyProjectFixture("AWAITING_ADVISOR");
    await advisingProjects(fixture, ["ACTIVE", "DRAFT", "AWAITING_ADVISOR", "CLOSED"]);

    const response = await decideReq(fixture.advisorHeaders, fixture.project.id, { accept: true });

    expect(response.status).toBe(200);
  });

  it("API-140: GVHD đã đủ đề tài không đồng ý thêm được nhưng vẫn trả lại được", async () => {
    const fixture = await readyProjectFixture("AWAITING_ADVISOR");
    await advisingProjects(fixture, ["ACTIVE", "ACTIVE"]);

    const accepted = await decideReq(fixture.advisorHeaders, fixture.project.id, { accept: true });
    await expectError(accepted, 409, "CONFLICT");

    const returned = await decideReq(fixture.advisorHeaders, fixture.project.id, {
      accept: false,
      reason: "Đã đủ đề tài",
    });
    expect(returned.status).toBe(200);
  });

  it("hai lần đồng ý song song chỉ một lần lấy được chỗ cuối", async () => {
    const fixture = await readyProjectFixture("AWAITING_ADVISOR");
    const [, other] = await advisingProjects(fixture, ["ACTIVE", "AWAITING_ADVISOR"]);

    const responses = await Promise.all(
      [fixture.project.id, other!.id].map((id) =>
        decideReq(fixture.advisorHeaders, id, { accept: true }),
      ),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
  });
});
