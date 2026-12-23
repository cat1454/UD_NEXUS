// Duyệt hồ sơ theo cấp quản lý (T-432, ADR-44): cấp trên trực tiếp duyệt, Quản trị ĐHĐN duyệt thay khi quá hạn.
// Cần DATABASE_URL.
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { defaultAdminOrganizerUnitDeps } from "@/lib/admin/organizer-units/deps";
import { reviewAdminOrganizerUnitEndpoint } from "@/lib/admin/organizer-units/endpoints";
import { createReviewAdminOrganizerUnitHandler } from "@/lib/admin/organizer-units/handlers";
import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { listChildUnitsEndpoint, reviewChildUnitEndpoint } from "./endpoints";
import { createListChildUnitsHandler, createReviewChildUnitHandler } from "./handlers";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const SEVEN_DAYS_MS = 7 * 86_400_000;

type Params = Record<string, string>;
type Route = (request: Request, context: { params: Promise<Params> }) => Promise<Response>;
interface Actor {
  readonly id: string;
  readonly headers: Record<string, string>;
}

let db: IsolatedTestDatabase;
let factories: TestFactories;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_child_units");
  factories = createTestFactories(db.prisma);
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => {
  await db?.drop();
});

const deps = { ...defaultAdminOrganizerUnitDeps, prisma: () => db.prisma, now: () => NOW };
const list = apiRoute(listChildUnitsEndpoint, createListChildUnitsHandler(deps));
const review = apiRoute(reviewChildUnitEndpoint, createReviewChildUnitHandler(deps));
const adminReview = apiRoute(
  reviewAdminOrganizerUnitEndpoint,
  createReviewAdminOrganizerUnitHandler(deps),
);

async function actor(systemRole: "STUDENT" | "ADMIN" = "STUDENT"): Promise<Actor> {
  const user = await factories.user({ systemRole });
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole,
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
  return {
    id: user.id,
    headers: {
      cookie: `${SESSION_COOKIE}=${token}`,
      [CSRF_HEADER]: deriveCsrfToken(token),
      "content-type": "application/json",
    },
  };
}

async function send(route: Route, by: Actor, params: Params, body?: unknown, query = "") {
  const response = await route(
    new Request(`http://localhost/api/v1/test${query}`, {
      method: body === undefined ? "GET" : "PATCH",
      headers: by.headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve(params) },
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

let sequence = 0;
async function unit(
  unitType: string,
  universityId: string | null,
  parentId: string | null,
  options: { status?: string; submittedAt?: Date } = {},
) {
  const lead = await actor();
  const row = await db.prisma.organizerUnit.create({
    data: {
      name: `${unitType} ${++sequence}`,
      unitType,
      universityId,
      parentId,
      status: options.status ?? "APPROVED",
      submittedAt: options.submittedAt ?? NOW,
      contactUserId: lead.id,
      contactName: "Đại diện",
      contactEmail: "contact@example.test",
      evidenceUrl: "https://example.test/proof",
      members: { create: { userId: lead.id, role: "LEAD" } },
    },
  });
  return { id: row.id, lead };
}

async function tree() {
  const { id: dut } = await factories.university();
  const udnUnion = await unit("YOUTH_UNION", null, null);
  const dutUnion = await unit("YOUTH_UNION", dut, udnUnion.id);
  const dutAssociation = await unit("STUDENT_ASSOCIATION", dut, null);
  const club = await unit("CLUB", dut, dutUnion.id, { status: "PENDING" });
  return { dut, udnUnion, dutUnion, dutAssociation, club };
}

const APPROVE = { decision: "APPROVE", reason: "Hồ sơ hợp lệ" };
const decide = (parentId: string, childUnitId: string, by: Actor, body: unknown = APPROVE) =>
  send(review, by, { unitId: parentId, childUnitId }, body);
const decideAsAdmin = (unitId: string, by: Actor) => send(adminReview, by, { unitId }, APPROVE);
const statusOf = async (id: string) =>
  (await db.prisma.organizerUnit.findUniqueOrThrow({ where: { id } })).status;

describe("API-200 duyệt hồ sơ đơn vị trực thuộc", () => {
  it("Chủ trì Đoàn trường duyệt CLB trực thuộc, ghi nhật ký và báo cho đại diện CLB", async () => {
    const t = await tree();
    expect(await decide(t.dutUnion.id, t.club.id, t.dutUnion.lead)).toMatchObject({
      status: 200,
      body: { status: "APPROVED", reviewNote: "Hồ sơ hợp lệ" },
    });
    expect(await db.prisma.auditLog.findMany({ where: { targetId: t.club.id } })).toMatchObject([
      { action: "ORGANIZER_UNIT_APPROVED", actorId: t.dutUnion.lead.id },
    ]);
    const events = await db.prisma.outboxEvent.findMany({ where: { aggregateId: t.club.id } });
    expect(JSON.stringify(events.map(({ payload }) => payload))).toContain(t.club.lead.id);
  });

  it("từ chối hoặc yêu cầu bổ sung mà không có lý do bị chặn", async () => {
    const t = await tree();
    for (const decision of ["REJECT", "NEEDS_INFO"]) {
      const result = await decide(t.dutUnion.id, t.club.id, t.dutUnion.lead, {
        decision,
        reason: " ",
      });
      expect(result.body).toMatchObject({ errorCode: "VALIDATION_ERROR" });
    }
    expect(await statusOf(t.club.id)).toBe("PENDING");
  });

  it("cấp cao hơn nhận 403, nhánh khác nhận 404", async () => {
    const t = await tree();
    expect((await decide(t.udnUnion.id, t.club.id, t.udnUnion.lead)).status).toBe(403);
    expect((await decide(t.dutAssociation.id, t.club.id, t.dutAssociation.lead)).status).toBe(404);
    // Mượn mã đơn vị quản lý của người khác cũng không được.
    expect((await decide(t.dutUnion.id, t.club.id, t.dutAssociation.lead)).status).toBe(404);
    expect(await statusOf(t.club.id)).toBe("PENDING");
  });

  it("Cộng tác viên của cấp trên và người cũng thuộc đơn vị đang duyệt nhận 403", async () => {
    const t = await tree();
    const collaborator = await actor();
    await db.prisma.organizerMember.create({
      data: { organizerUnitId: t.dutUnion.id, userId: collaborator.id, role: "COLLABORATOR" },
    });
    expect((await decide(t.dutUnion.id, t.club.id, collaborator)).status).toBe(403);

    await db.prisma.organizerMember.create({
      data: { organizerUnitId: t.club.id, userId: t.dutUnion.lead.id, role: "COLLABORATOR" },
    });
    expect((await decide(t.dutUnion.id, t.club.id, t.dutUnion.lead)).status).toBe(403);
    expect(await statusOf(t.club.id)).toBe("PENDING");
  });

  it("hai Chủ trì duyệt cùng lúc chỉ một người thành công", async () => {
    const t = await tree();
    const second = await actor();
    await db.prisma.organizerMember.create({
      data: { organizerUnitId: t.dutUnion.id, userId: second.id, role: "LEAD" },
    });
    const results = await Promise.all(
      [t.dutUnion.lead, second].map((by) => decide(t.dutUnion.id, t.club.id, by)),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await db.prisma.auditLog.count({ where: { targetId: t.club.id } })).toBe(1);
  });
});

describe("API-119 Quản trị ĐHĐN duyệt thay", () => {
  it("đúng 7 ngày bị chặn, quá 7 ngày kể từ lần gửi gần nhất thì được", async () => {
    const t = await tree();
    const admin = await actor("ADMIN");
    const setSubmittedAt = (submittedAt: Date) =>
      db.prisma.organizerUnit.update({ where: { id: t.club.id }, data: { submittedAt } });

    await setSubmittedAt(new Date(NOW.getTime() - SEVEN_DAYS_MS));
    expect((await decideAsAdmin(t.club.id, admin)).status).toBe(409);
    await setSubmittedAt(new Date(NOW.getTime() - SEVEN_DAYS_MS - 1));
    expect((await decideAsAdmin(t.club.id, admin)).status).toBe(200);
  });

  it("duyệt ngay khi chưa có cấp trên hoặc cấp trên không còn Chủ trì hoạt động", async () => {
    const t = await tree();
    const admin = await actor("ADMIN");
    const faculty = await unit("FACULTY", t.dut, null, { status: "PENDING" });
    expect((await decideAsAdmin(faculty.id, admin)).status).toBe(200);

    expect((await decideAsAdmin(t.club.id, admin)).status).toBe(409);
    await db.prisma.user.update({
      where: { id: t.dutUnion.lead.id },
      data: { accountStatus: "SUSPENDED" },
    });
    expect((await decideAsAdmin(t.club.id, admin)).status).toBe(200);
  });
});

describe("API-199 hàng chờ duyệt", () => {
  it("chỉ gồm đơn vị trực thuộc trực tiếp, lọc theo trạng thái, gửi trước đứng trước", async () => {
    const t = await tree();
    const older = await unit("CLUB", t.dut, t.dutUnion.id, {
      status: "PENDING",
      submittedAt: new Date(NOW.getTime() - 1_000),
    });
    const approved = await unit("CLUB", t.dut, t.dutUnion.id);
    const ids = async (parentId: string, by: Actor, query = "") =>
      (
        (await send(list, by, { unitId: parentId }, undefined, query)).body.data as { id: string }[]
      ).map(({ id }) => id);

    expect(await ids(t.dutUnion.id, t.dutUnion.lead, "?status=PENDING")).toEqual([
      older.id,
      t.club.id,
    ]);
    expect(await ids(t.dutUnion.id, t.dutUnion.lead)).toContain(approved.id);
    expect(await ids(t.udnUnion.id, t.udnUnion.lead)).toEqual([t.dutUnion.id]);
    expect((await send(list, t.club.lead, { unitId: t.dutUnion.id })).status).toBe(404);
  });
});
