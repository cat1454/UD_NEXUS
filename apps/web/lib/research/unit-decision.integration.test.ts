// API-141 trên PostgreSQL thật (R05, QT14, T-156).
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { defaultResearchDeps } from "./deps";
import { unitDecisionRoute } from "./unit-decision";
import { advisorDecisionRoute, submitResearchProjectRoute } from "./workflow";

let db: IsolatedTestDatabase;
let factory: TestFactories;
const deps = { ...defaultResearchDeps, prisma: () => db.prisma };
const routes = {
  submit: submitResearchProjectRoute(deps),
  "advisor-decision": advisorDecisionRoute(deps),
  "unit-decision": unitDecisionRoute(deps),
};

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t156");
  factory = createTestFactories(db.prisma);
});
beforeEach(() => db.reset());
afterAll(() => db?.drop());

type Headers = Record<string, string>;

async function login(user: { id: string; systemRole: string }): Promise<Headers> {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t156",
    now: new Date(),
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

function call(action: keyof typeof routes, headers: Headers, id: string, body?: unknown) {
  return routes[action](
    new Request(`http://localhost/api/v1/research-projects/${id}/${action}`, {
      method: "POST",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ id }) },
  );
}
const decide = (headers: Headers, id: string, body: unknown = { approve: true }) =>
  call("unit-decision", headers, id, body);

async function expectError(response: Response, status: number, errorCode: string) {
  const body: unknown = await response.json();
  expect({ status: response.status, body }).toMatchObject({
    status,
    body: { errorCode },
  });
}

const staff = () => factory.user({ systemRole: "STAFF" });

async function officerOf(organizerUnitId: string, role = "LEAD", revokedAt: Date | null = null) {
  const user = await staff();
  await db.prisma.organizerMember.create({
    data: { organizerUnitId, userId: user.id, role, revokedAt },
  });
  return user;
}

async function fixture(options: { status?: string; advisorApproved?: boolean } = {}) {
  const { status = "AWAITING_UNIT", advisorApproved = true } = options;
  const university = await factory.university();
  const lead = await factory.user({ universityId: university.id, studentCode: "102220156" });
  const advisor = await staff();
  const unit = await factory.organizerUnit({ universityId: university.id, status: "APPROVED" });
  const officer = await officerOf(unit.id);
  const project = await db.prisma.researchProject.create({
    data: {
      leadId: lead.id,
      advisorId: advisor.id,
      unitId: unit.id,
      title: "Quan trắc chất lượng nước",
      summary: "Đo pH theo thời gian thực",
      question: "Sai số bao nhiêu?",
      objective: "Dưới 5%",
      method: "So sánh đối chứng",
      status,
    },
  });
  if (advisorApproved) {
    await db.prisma.researchDecision.create({
      data: { projectId: project.id, actorId: advisor.id, stage: "ADVISOR", approved: true },
    });
  }
  return { lead, advisor, unit, officer, project, headers: await login(officer) };
}

const statusOf = async (id: string) =>
  (await db.prisma.researchProject.findUniqueOrThrow({ where: { id } })).status;
const noticesOf = async (projectId: string) =>
  (await db.prisma.outboxEvent.findMany({ where: { aggregateId: projectId } })).map((event) => {
    const { type, recipientIds } = event.payload as { type: string; recipientIds: string[] };
    return { type, recipientIds };
  });
const unitDecisions = (projectId: string) =>
  db.prisma.researchDecision.findMany({ where: { projectId, stage: "UNIT" } });

describe("API-141 · đơn vị duyệt hoặc trả (R05, QT14)", () => {
  it("duyệt: AWAITING_UNIT → ACTIVE và ghi một quyết định bước UNIT", async () => {
    const { project, officer, headers, lead, advisor } = await fixture();
    const response = await decide(headers, project.id);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      id: project.id,
      status: "ACTIVE",
      decision: { stage: "UNIT", approved: true, reason: null, actorId: officer.id },
    });
    expect(await statusOf(project.id)).toBe("ACTIVE");
    expect(await unitDecisions(project.id)).toHaveLength(1);
    expect(await noticesOf(project.id)).toEqual([
      { type: "RESEARCH_UNIT_APPROVED", recipientIds: [lead.id, advisor.id].sort() },
    ]);
  });

  it("COLLABORATOR trả về: AWAITING_UNIT → DRAFT, lưu lý do đã bỏ khoảng trắng", async () => {
    const { project, unit, lead, advisor } = await fixture();
    const headers = await login(await officerOf(unit.id, "COLLABORATOR"));
    const response = await decide(headers, project.id, {
      approve: false,
      reason: "  Bổ sung phương pháp  ",
    });
    expect(response.status).toBe(200);
    expect(await statusOf(project.id)).toBe("DRAFT");
    expect(await unitDecisions(project.id)).toMatchObject([
      { approved: false, reason: "Bổ sung phương pháp" },
    ]);
    expect(await noticesOf(project.id)).toEqual([
      { type: "RESEARCH_UNIT_RETURNED", recipientIds: [lead.id, advisor.id].sort() },
    ]);
  });

  it("trả về thiếu lý do nhận 400 và giữ nguyên trạng thái", async () => {
    const { project, headers } = await fixture();
    await expectError(
      await decide(headers, project.id, { approve: false, reason: "  " }),
      400,
      "VALIDATION_ERROR",
    );
    expect(await statusOf(project.id)).toBe("AWAITING_UNIT");
    expect(await unitDecisions(project.id)).toHaveLength(0);
  });

  it.each(["DRAFT", "AWAITING_ADVISOR", "ACTIVE", "AWAITING_ACCEPTANCE", "CLOSED"])(
    "đề tài %s nhận 409 và không ghi quyết định",
    async (status) => {
      const { project, headers } = await fixture({ status });
      await expectError(await decide(headers, project.id), 409, "CONFLICT");
      expect(await statusOf(project.id)).toBe(status);
      expect(await unitDecisions(project.id)).toHaveLength(0);
    },
  );
});

describe("API-141 · phân quyền", () => {
  it("cán bộ đơn vị khác, cán bộ đã thu hồi, GVHD, chủ nhiệm và người lạ nhận 404", async () => {
    const { project, unit, advisor, lead } = await fixture();
    const otherUnit = await factory.organizerUnit({ status: "APPROVED" });
    const outsiders = [
      await officerOf(otherUnit.id),
      await officerOf(unit.id, "LEAD", new Date()),
      advisor,
      lead,
      await staff(),
    ];
    for (const user of outsiders) {
      // Thân sai vẫn nhận 404: phạm vi được kiểm trước đầu vào.
      await expectError(await decide(await login(user), project.id, {}), 404, "NOT_FOUND");
    }
    expect(await statusOf(project.id)).toBe("AWAITING_UNIT");
  });

  it("chủ nhiệm hoặc cộng sự đồng thời là cán bộ đơn vị không tự duyệt được", async () => {
    const { project, unit, lead } = await fixture();
    const member = await factory.user({});
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: member.id, status: "ACCEPTED" },
    });
    for (const user of [lead, member]) {
      await db.prisma.organizerMember.create({
        data: { organizerUnitId: unit.id, userId: user.id, role: "COLLABORATOR" },
      });
      await expectError(await decide(await login(user), project.id), 404, "NOT_FOUND");
    }
  });

  it("GVHD đồng thời là Chủ trì đơn vị không tự duyệt đề tài mình hướng dẫn", async () => {
    const { project, unit, advisor, headers } = await fixture();
    await db.prisma.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: advisor.id, role: "LEAD" },
    });
    await expectError(await decide(await login(advisor), project.id), 404, "NOT_FOUND");
    expect(await unitDecisions(project.id)).toHaveLength(0);
    expect((await decide(headers, project.id)).status).toBe(200);
  });

  it("đơn vị không còn được duyệt thì cán bộ nhận 404", async () => {
    const { project, unit, headers } = await fixture();
    await db.prisma.organizerUnit.update({
      where: { id: unit.id },
      data: { status: "REJECTED", reviewNote: "Ngừng hoạt động" },
    });
    await expectError(await decide(headers, project.id), 404, "NOT_FOUND");
  });

  it("NCKH-TC-08: GVHD chưa từng đồng ý thì cán bộ nhận 404", async () => {
    const { project, headers } = await fixture({
      status: "AWAITING_ADVISOR",
      advisorApproved: false,
    });
    await expectError(await decide(headers, project.id), 404, "NOT_FOUND");
  });

  it("chưa đăng nhập 401, thiếu CSRF 403, tài khoản bị khóa 403", async () => {
    const { project, officer, headers } = await fixture();
    await expectError(await decide({}, project.id), 401, "UNAUTHENTICATED");
    await expectError(await decide({ cookie: headers.cookie! }, project.id), 403, "CSRF_INVALID");
    await db.prisma.user.update({
      where: { id: officer.id },
      data: { accountStatus: "SUSPENDED" },
    });
    await expectError(await decide(headers, project.id), 403, "ACCOUNT_SUSPENDED");
  });
});

describe("API-141 · gửi lại và đồng thời", () => {
  it("NCKH-TC-09: sau khi đơn vị trả về, gửi lại phải qua GVHD trước", async () => {
    const { project, lead, advisor, headers } = await fixture({
      status: "AWAITING_ADVISOR",
      advisorApproved: false,
    });
    const [leadHeaders, advisorHeaders] = [await login(lead), await login(advisor)];
    const ok = async (response: Promise<Response>) => expect((await response).status).toBe(200);

    await ok(
      call("advisor-decision", advisorHeaders, project.id, {
        accept: false,
        reason: "Sửa mục tiêu",
      }),
    );
    await ok(call("submit", leadHeaders, project.id));
    await ok(call("advisor-decision", advisorHeaders, project.id, { accept: true }));
    await ok(decide(headers, project.id, { approve: false, reason: "Thiếu kinh phí" }));
    await ok(call("submit", leadHeaders, project.id));

    expect(await statusOf(project.id)).toBe("AWAITING_ADVISOR");
    await expectError(await decide(headers, project.id), 409, "CONFLICT");
    expect(await db.prisma.researchDecision.count({ where: { projectId: project.id } })).toBe(3);
  });

  it("NCKH-TC-10: duyệt và trả về song song chỉ một yêu cầu thành công", async () => {
    const { project, unit, headers } = await fixture();
    const otherHeaders = await login(await officerOf(unit.id));
    const responses = await Promise.all([
      decide(headers, project.id),
      decide(otherHeaders, project.id, { approve: false, reason: "Chưa đạt" }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const decisions = await unitDecisions(project.id);
    expect(decisions).toHaveLength(1);
    expect(await statusOf(project.id)).toBe(decisions[0]!.approved ? "ACTIVE" : "DRAFT");
  });

  it("cán bộ bị thu hồi trong lúc chờ khóa đề tài thì không duyệt được", async () => {
    const { project, unit, officer, headers } = await fixture();
    let pending: Promise<Response> | undefined;
    await db.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM research_projects WHERE id = ${project.id}::uuid FOR UPDATE`;
      pending = decide(headers, project.id);
      await expect
        .poll(async () => {
          const [row] = await db.prisma.$queryRaw<{ waiting: bigint }[]>`
            SELECT count(*) AS waiting FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
              AND query LIKE '%research_projects%'`;
          return Number(row?.waiting ?? 0);
        })
        .toBeGreaterThan(0);
      await tx.organizerMember.update({
        where: { organizerUnitId_userId: { organizerUnitId: unit.id, userId: officer.id } },
        data: { revokedAt: new Date() },
      });
    });
    await expectError(await pending!, 404, "NOT_FOUND");
    expect(await statusOf(project.id)).toBe("AWAITING_UNIT");
  });
});
