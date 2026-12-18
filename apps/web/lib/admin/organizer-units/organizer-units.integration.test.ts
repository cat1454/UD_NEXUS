import type { ErrorBody } from "@ud-nexus/core";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { verifyAuditLogIntegrity } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { requireSession } from "@/lib/auth/guard";
import { createOrganizerInvitationEndpoint } from "@/lib/invitations/create-contract";
import { createOrganizerInvitationHandler } from "@/lib/invitations/create";

import {
  defaultAdminOrganizerUnitDeps,
  recordOrganizerUnitReviewAudit,
  notifyOrganizerUnitReview,
  type AdminOrganizerUnitDeps,
} from "./deps";
import { listAdminOrganizerUnitsEndpoint, reviewAdminOrganizerUnitEndpoint } from "./endpoints";
import {
  createListAdminOrganizerUnitsHandler,
  createReviewAdminOrganizerUnitHandler,
} from "./handlers";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-17T10:00:00.000Z");

let db: IsolatedTestDatabase;
let factories: TestFactories;
let admin: { id: string; systemRole: string };
let adminHeaders: HeadersInit;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t026");
  factories = createTestFactories(db.prisma);
}, 120_000);

beforeEach(async () => {
  await db.reset();
  admin = await factories.user({ systemRole: "ADMIN" });
  const session = await createSession(db.prisma, {
    userId: admin.id,
    systemRole: admin.systemRole,
    userAgent: "vitest-t026",
    now: NOW,
  });
  adminHeaders = {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
});

afterAll(async () => {
  await db?.drop();
});

function routes(overrides: Partial<AdminOrganizerUnitDeps> = {}) {
  const deps: AdminOrganizerUnitDeps = {
    ...defaultAdminOrganizerUnitDeps,
    prisma: () => db.prisma,
    now: () => NOW,
    recordAudit: recordOrganizerUnitReviewAudit,
    notifyReview: notifyOrganizerUnitReview,
    ...overrides,
  };
  return {
    list: apiRoute(listAdminOrganizerUnitsEndpoint, createListAdminOrganizerUnitsHandler(deps)),
    review: apiRoute(reviewAdminOrganizerUnitEndpoint, createReviewAdminOrganizerUnitHandler(deps)),
  };
}

async function seedUnit(name: string, status: "PENDING" | "NEEDS_INFO" = "PENDING") {
  const university = await factories.university();
  const contact = await factories.user({ systemRole: "STAFF", universityId: university.id });
  const member = await factories.user({ systemRole: "STAFF", universityId: university.id });
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: university.id,
      name,
      unitType: "CLUB",
      contactUserId: contact.id,
      status,
      contactName: "Contact",
      contactEmail: `${unitSlug(name)}@udn.test`,
    },
  });
  await db.prisma.organizerMember.createMany({
    data: [
      { organizerUnitId: unit.id, userId: contact.id, role: "LEAD" },
      { organizerUnitId: unit.id, userId: member.id, role: "COLLABORATOR" },
    ],
  });
  return { university, unit, contact, member };
}

function unitSlug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function reviewRequest(unitId: string, decision: string, reason?: string) {
  return [
    new Request(`${ORIGIN}/api/v1/admin/organizer-units/${unitId}/review`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ decision, ...(reason === undefined ? {} : { reason }) }),
    }),
    { params: Promise.resolve({ unitId }) },
  ] as const;
}

describe("PostgreSQL integration — API-118 / API-119", () => {
  it("API-118 filters by status and university and paginates stable rows", async () => {
    const first = await seedUnit("T026 First");
    const second = await seedUnit("T026 Second");
    const list = routes().list;

    const response = await list(
      new Request(
        `${ORIGIN}/api/v1/admin/organizer-units?status=PENDING&universityId=${first.university.id}&page=1&size=1`,
        { headers: adminHeaders },
      ),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: [{ id: first.unit.id, status: "PENDING", university: { id: first.university.id } }],
      meta: { page: 1, size: 1, total: 1, totalPages: 1 },
    });
    expect(second.unit.id).not.toBe(first.unit.id);
  });

  it("API-119 commits one decision, audit and notification for concurrent reviewers", async () => {
    const { unit, contact, member } = await seedUnit("T026 Concurrent");
    const review = routes().review;
    const [a, b] = await Promise.all([
      review(...reviewRequest(unit.id, "NEEDS_INFO", "Bổ sung hồ sơ")),
      review(...reviewRequest(unit.id, "APPROVE", "Đủ điều kiện")),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const stored = await db.prisma.organizerUnit.findUniqueOrThrow({ where: { id: unit.id } });
    expect(["APPROVED", "NEEDS_INFO"]).toContain(stored.status);
    expect(stored.reviewedById).toBe(admin.id);
    expect(stored.reviewedAt).toEqual(NOW);
    expect(
      await db.prisma.auditLog.count({
        where: { targetId: unit.id, targetType: "ORGANIZER_UNIT" },
      }),
    ).toBe(1);
    const outbox = await db.prisma.outboxEvent.findMany({
      where: { aggregateType: "ORGANIZER_UNIT", aggregateId: unit.id, eventType: "NOTIFY" },
      select: { payload: true },
    });
    expect(outbox).toHaveLength(1);
    const notified = outbox[0]?.payload as { recipientIds: string[] };
    expect(notified.recipientIds).toEqual(expect.arrayContaining([contact.id, member.id]));
    expect(await verifyAuditLogIntegrity(db.prisma)).toMatchObject({ valid: true });
  });

  it("enforces QT2: the unit cannot invite before approval and can after API-119 APPROVE", async () => {
    const { unit, contact } = await seedUnit("T026 QT2");
    await db.prisma.consentRecord.create({
      data: {
        userId: contact.id,
        purpose: "CORE_PROCESSING",
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: NOW,
      },
    });
    const session = await createSession(db.prisma, {
      userId: contact.id,
      systemRole: "STAFF",
      userAgent: "vitest-t026-qt2",
      now: NOW,
    });
    const leadHeaders = {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: deriveCsrfToken(session.token),
      "content-type": "application/json",
    };
    const invite = apiRoute(
      createOrganizerInvitationEndpoint,
      createOrganizerInvitationHandler({
        prisma: () => db.prisma,
        now: () => NOW,
        session: requireSession,
      }),
    );
    const inviteRequest = () =>
      new Request(`${ORIGIN}/api/v1/organizer/units/${unit.id}/member-invitations`, {
        method: "POST",
        headers: leadHeaders,
        body: JSON.stringify({ email: "new-organizer@udn.test", role: "COLLABORATOR" }),
      });
    const context = { params: Promise.resolve({ unitId: unit.id }) };

    const beforeApproval = await invite(inviteRequest(), context);
    expect(beforeApproval.status).toBe(403);
    expect(await beforeApproval.json()).toMatchObject({ errorCode: "UNIT_NOT_APPROVED" });
    expect(await db.prisma.invitation.count({ where: { organizerUnitId: unit.id } })).toBe(0);

    const approved = await routes().review(...reviewRequest(unit.id, "APPROVE", "Hồ sơ hợp lệ"));
    expect(approved.status).toBe(200);
    const afterApproval = await invite(inviteRequest(), context);
    expect(afterApproval.status).toBe(201);
    expect(
      await db.prisma.invitation.count({ where: { organizerUnitId: unit.id, status: "PENDING" } }),
    ).toBe(1);
  });

  it("rolls back state and audit if enqueueing notification fails", async () => {
    const { unit } = await seedUnit("T026 Rollback");
    const failing = routes({
      notifyReview: () => Promise.reject(new Error("notification enqueue failed")),
    }).review;
    const response = await failing(...reviewRequest(unit.id, "REJECT", "Không hợp lệ"));
    expect(response.status).toBe(500);
    expect(((await response.json()) as ErrorBody).errorCode).toBe("INTERNAL_ERROR");
    expect(
      (await db.prisma.organizerUnit.findUniqueOrThrow({ where: { id: unit.id } })).status,
    ).toBe("PENDING");
    expect(
      await db.prisma.auditLog.count({
        where: { targetId: unit.id, targetType: "ORGANIZER_UNIT" },
      }),
    ).toBe(0);
    expect(await db.prisma.outboxEvent.count({ where: { aggregateId: unit.id } })).toBe(0);
  });

  it("keeps a NEEDS_INFO resubmission cycle and lets only the next PENDING decision proceed", async () => {
    const { unit, contact } = await seedUnit("T026 Resubmit");
    const review = routes().review;
    expect((await review(...reviewRequest(unit.id, "NEEDS_INFO", "Thiếu quyết định"))).status).toBe(
      200,
    );

    await db.prisma.organizerUnit.update({
      where: { id: unit.id },
      data: { status: "PENDING" },
    });
    expect((await review(...reviewRequest(unit.id, "APPROVE", "Đã bổ sung hợp lệ"))).status).toBe(
      200,
    );
    const stored = await db.prisma.organizerUnit.findUniqueOrThrow({ where: { id: unit.id } });
    expect(stored.status).toBe("APPROVED");
    expect(stored.reviewedById).toBe(admin.id);
    expect(await db.prisma.auditLog.count({ where: { targetId: unit.id } })).toBe(2);
    const notifications = await db.prisma.outboxEvent.findMany({
      where: { aggregateId: unit.id, eventType: "NOTIFY" },
      select: { idempotencyKey: true, payload: true },
    });
    expect(notifications).toHaveLength(2);
    expect(new Set(notifications.map(({ idempotencyKey }) => idempotencyKey)).size).toBe(2);
    expect(
      notifications.every(({ payload }) =>
        (payload as { recipientIds: string[] }).recipientIds.includes(contact.id),
      ),
    ).toBe(true);
  });
});
