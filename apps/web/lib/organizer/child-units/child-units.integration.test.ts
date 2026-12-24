// Duyệt hồ sơ theo cấp quản lý (T-432, ADR-44, ADR-55): chỉ Chủ trì cấp trên trực tiếp duyệt.
// Cần DATABASE_URL.
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { recordUnitReview, verifyAuditLogIntegrity } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { createOrganizerInvitationHandler } from "@/lib/invitations/create";
import { createOrganizerInvitationEndpoint } from "@/lib/invitations/create-contract";

import { defaultChildUnitDeps } from "./deps";
import { listChildUnitsEndpoint, reviewChildUnitEndpoint } from "./endpoints";
import { createListChildUnitsHandler, createReviewChildUnitHandler } from "./handlers";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const FIFTEEN_DAYS_MS = 15 * 86_400_000;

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

const deps = { ...defaultChildUnitDeps, prisma: () => db.prisma, now: () => NOW };
const list = apiRoute(listChildUnitsEndpoint, createListChildUnitsHandler(deps));
const review = apiRoute(reviewChildUnitEndpoint, createReviewChildUnitHandler(deps));
const invite = apiRoute(
  createOrganizerInvitationEndpoint,
  createOrganizerInvitationHandler({ ...deps, session: requireSession }),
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

describe("API-200 trạng thái hồ sơ", () => {
  const notices = (unitId: string) =>
    db.prisma.outboxEvent.findMany({ where: { aggregateId: unitId, eventType: "NOTIFY" } });

  it("Quản trị ĐHĐN không duyệt thay, kể cả khi hồ sơ quá hạn", async () => {
    const t = await tree();
    const admin = await actor("ADMIN");
    await db.prisma.organizerUnit.update({
      where: { id: t.club.id },
      data: { submittedAt: new Date(NOW.getTime() - FIFTEEN_DAYS_MS - 1) },
    });
    expect((await decide(t.dutUnion.id, t.club.id, admin)).status).toBe(404);
    expect(await statusOf(t.club.id)).toBe("PENDING");
  });

  it("yêu cầu bổ sung rồi duyệt lại: mỗi quyết định một nhật ký và một thông báo", async () => {
    const t = await tree();
    const needsInfo = { decision: "NEEDS_INFO", reason: "Thiếu quyết định thành lập" };
    expect((await decide(t.dutUnion.id, t.club.id, t.dutUnion.lead, needsInfo)).status).toBe(200);
    expect((await decide(t.dutUnion.id, t.club.id, t.dutUnion.lead)).status).toBe(409);
    await db.prisma.organizerUnit.update({
      where: { id: t.club.id },
      data: { status: "PENDING" },
    });
    expect((await decide(t.dutUnion.id, t.club.id, t.dutUnion.lead)).status).toBe(200);
    expect(await db.prisma.auditLog.count({ where: { targetId: t.club.id } })).toBe(2);
    expect(await notices(t.club.id)).toHaveLength(2);
    expect(await verifyAuditLogIntegrity(db.prisma)).toMatchObject({ valid: true });
  });

  it("lỗi giữa chừng thì trạng thái và nhật ký cũng quay lui", async () => {
    const t = await tree();
    const failing = apiRoute(
      reviewChildUnitEndpoint,
      createReviewChildUnitHandler({
        ...deps,
        recordReview: async (tx, input) => {
          await recordUnitReview(tx, input);
          throw new Error("lỗi sau khi ghi nhật ký");
        },
      }),
    );
    const params = { unitId: t.dutUnion.id, childUnitId: t.club.id };
    expect((await send(failing, t.dutUnion.lead, params, APPROVE)).status).toBe(500);
    expect(await statusOf(t.club.id)).toBe("PENDING");
    expect(await db.prisma.auditLog.count()).toBe(0);
    expect(await notices(t.club.id)).toEqual([]);
  });

  it("đơn vị chưa duyệt không mời được thành viên, duyệt xong thì mời được (QT2)", async () => {
    const t = await tree();
    const inviteMember = async () => {
      const response = await invite(
        new Request("http://localhost/api/v1/test", {
          method: "POST",
          headers: t.club.lead.headers,
          body: JSON.stringify({ email: "moi@example.test", role: "COLLABORATOR" }),
        }),
        { params: Promise.resolve({ unitId: t.club.id }) },
      );
      return response.status;
    };
    expect(await inviteMember()).toBe(403);
    await decide(t.dutUnion.id, t.club.id, t.dutUnion.lead);
    expect(await inviteMember()).toBe(201);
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
    const { body } = await send(list, t.dutUnion.lead, { unitId: t.dutUnion.id });
    expect(body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: approved.id, autoApproveAt: null }),
        expect.objectContaining({
          id: t.club.id,
          autoApproveAt: new Date(NOW.getTime() + FIFTEEN_DAYS_MS).toISOString(),
        }),
      ]),
    );
    expect(await ids(t.udnUnion.id, t.udnUnion.lead)).toEqual([t.dutUnion.id]);
    expect((await send(list, t.club.lead, { unitId: t.dutUnion.id })).status).toBe(404);
  });
});
