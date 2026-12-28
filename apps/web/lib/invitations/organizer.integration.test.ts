import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { appendOrganizerMemberAudit, canonicalAuditJson, hashAuditRow } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { beforeAll, beforeEach, afterAll, describe, expect, it } from "vitest";
import { apiRoute } from "@/lib/api/route";
import { organizerUnitDeps } from "@/lib/organizer/units/deps";
import { createSession, deriveCsrfToken, SESSION_COOKIE, CSRF_HEADER } from "@/lib/auth/session";
import { requireSession } from "@/lib/auth/guard";
import { createOrganizerUnitEndpoint } from "@/lib/organizer/units/endpoints";
import { createCreateOrganizerUnitHandler } from "@/lib/organizer/units/handlers";
import { createOrganizerInvitationEndpoint } from "./create-contract";
import { createOrganizerInvitationHandler } from "./create";
import { createListOrganizerMembersHandler } from "@/lib/organizer/members/list";
import { listOrganizerMembersEndpoint } from "@/lib/organizer/members/endpoints";
import {
  createRevokeOrganizerMemberHandler,
  createUpdateOrganizerMemberHandler,
} from "@/lib/organizer/members/handlers";
import {
  revokeOrganizerMemberEndpoint,
  updateOrganizerMemberEndpoint,
} from "@/lib/organizer/members/endpoints";

const now = new Date("2026-12-15T12:00:00.000Z");
let db: IsolatedTestDatabase;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t025p3");
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => db?.drop());

async function actorFixture(role: "LEAD" | "COLLABORATOR" = "LEAD") {
  const factories = createTestFactories(db.prisma);
  const university = await factories.university();
  const user = await factories.user();
  const headers = await sessionHeaders(user);
  const association = await factories.organizerUnit({
    universityId: university.id,
    unitType: "STUDENT_ASSOCIATION",
    status: "APPROVED",
  });
  const unitResponse = await apiRoute(
    createOrganizerUnitEndpoint,
    createCreateOrganizerUnitHandler({
      ...organizerUnitDeps,
      prisma: () => db.prisma,
      now: () => now,
    }),
  )(
    new Request("http://localhost/api/v1/organizer/units", {
      method: "POST",
      headers,
      body: JSON.stringify({
        universityId: university.id,
        name: "Test Unit",
        unitType: "CLUB",
        parentUnitId: association.id,
        contactName: "Contact",
        contactEmail: "contact@example.test",
        evidenceUrl: "https://example.test/proof",
      }),
    }),
  );
  expect(unitResponse.status).toBe(201);
  const unit = (await unitResponse.json()) as { id: string };
  await db.prisma.organizerUnit.update({ where: { id: unit.id }, data: { status: "APPROVED" } });
  if (role !== "LEAD")
    await db.prisma.organizerMember.update({
      where: { organizerUnitId_userId: { organizerUnitId: unit.id, userId: user.id } },
      data: { role },
    });
  return { user, unit, headers, factories };
}

async function sessionHeaders(user: { id: string; systemRole: string }) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now,
  });
  await db.prisma.consentRecord.create({
    data: {
      userId: user.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
}

function routes() {
  const deps = { prisma: () => db.prisma, now: () => now };
  const invitation = apiRoute(
    createOrganizerInvitationEndpoint,
    createOrganizerInvitationHandler({
      ...deps,
      session: requireSession,
    }),
  );
  const memberDeps = { ...deps, session: requireSession };
  return {
    invitation,
    patchMember: apiRoute(
      updateOrganizerMemberEndpoint,
      createUpdateOrganizerMemberHandler(memberDeps),
    ),
    deleteMember: apiRoute(
      revokeOrganizerMemberEndpoint,
      createRevokeOrganizerMemberHandler(memberDeps),
    ),
  };
}

function request(path: string, method: string, headers: Record<string, string>, body?: unknown) {
  return new Request(`http://localhost${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function invite(actor: { unit: { id: string }; headers: Record<string, string> }) {
  const unitId = actor.unit.id;
  return routes().invitation(
    request(`/api/v1/organizer/units/${unitId}/member-invitations`, "POST", actor.headers, {
      email: "invitee@example.test",
      role: "COLLABORATOR",
    }),
    { params: Promise.resolve({ unitId }) },
  );
}

describe("organizer invitation and audit on PostgreSQL", () => {
  it.each(["withdrawn", "old"])("rejects %s consent before returning members", async (kind) => {
    const actor = await actorFixture();
    await db.prisma.consentRecord.updateMany({
      where: { userId: actor.user.id },
      data: kind === "withdrawn" ? { withdrawnAt: now } : { policyVersion: "old" },
    });
    const handler = apiRoute(
      listOrganizerMembersEndpoint,
      createListOrganizerMembersHandler({ prisma: () => db.prisma, now: () => now }),
    );
    const response = await handler(
      request(`/api/v1/organizer/units/${actor.unit.id}/members`, "GET", actor.headers),
      { params: Promise.resolve({ unitId: actor.unit.id }) },
    );
    expect(response.status).toBe(403);
    const payload: unknown = await response.json();
    expect(payload).toMatchObject({ errorCode: "CONSENT_REQUIRED" });
    expect(payload).not.toHaveProperty("members");
    expect(payload).not.toHaveProperty("invitations");
  });

  it("returns all 101 invitations including the oldest", async () => {
    const actor = await actorFixture();
    await db.prisma.invitation.createMany({
      data: Array.from({ length: 101 }, (_, i) => ({
        kind: "ORGANIZER_MEMBER",
        organizerUnitId: actor.unit.id,
        email: `invite${i}@example.test`,
        memberRole: "COLLABORATOR",
        tokenHash: i.toString(16).padStart(64, "0"),
        invitedById: actor.user.id,
        createdAt: new Date(now.getTime() + i * 1000),
        expiresAt: new Date(now.getTime() + 86400000),
      })),
    });
    const handler = apiRoute(
      listOrganizerMembersEndpoint,
      createListOrganizerMembersHandler({ prisma: () => db.prisma, now: () => now }),
    );
    const response = await handler(
      request(`/api/v1/organizer/units/${actor.unit.id}/members`, "GET", actor.headers),
      { params: Promise.resolve({ unitId: actor.unit.id }) },
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { invitations: Array<{ email: string }> };
    expect(payload.invitations).toHaveLength(101);
    expect(payload.invitations).toContainEqual(
      expect.objectContaining({ email: "invite0@example.test" }),
    );
  });

  it.each(["email", "schoolEmail"] as const)(
    "rejects an existing member invited through their %s without creating an invitation or event",
    async (address) => {
      const actor = await actorFixture();
      const member = await actor.factories.user({
        email: "personal@example.test",
        schoolEmail: "student@university.test",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: (await actor.factories.university()).id,
        verifiedAt: now,
      });
      await db.prisma.organizerMember.create({
        data: {
          organizerUnitId: actor.unit.id,
          userId: member.id,
          addedById: actor.user.id,
          role: "COLLABORATOR",
        },
      });
      const response = await routes().invitation(
        request(
          `/api/v1/organizer/units/${actor.unit.id}/member-invitations`,
          "POST",
          actor.headers,
          {
            email: member[address]!,
            role: "COLLABORATOR",
          },
        ),
        { params: Promise.resolve({ unitId: actor.unit.id }) },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ errorCode: "CONFLICT" });
      expect(await db.prisma.invitation.count()).toBe(0);
      expect(await db.prisma.outboxEvent.count()).toBe(0);
    },
  );

  it("creates invitation and delivery event atomically without storing a token in the Outbox", async () => {
    const actor = await actorFixture();
    const endpoint = routes().invitation;
    const response = await endpoint(
      request(
        `/api/v1/organizer/units/${actor.unit.id}/member-invitations`,
        "POST",
        actor.headers,
        { email: "invitee@example.test", role: "COLLABORATOR" },
      ),
      { params: Promise.resolve({ unitId: actor.unit.id }) },
    );
    expect(response.status).toBe(201);
    const created = (await response.json()) as {
      invitationId: string;
      deliveryStatus: string;
      status: string;
    };
    expect(created).toMatchObject({ status: "PENDING", deliveryStatus: "PENDING" });
    const invitation = await db.prisma.invitation.findUniqueOrThrow({
      where: { id: created.invitationId },
    });
    const event = await db.prisma.outboxEvent.findUniqueOrThrow({
      where: { idempotencyKey: `send-organizer-invitation:${created.invitationId}` },
    });
    expect(invitation).toMatchObject({
      invitedById: actor.user.id,
      organizerUnitId: actor.unit.id,
      expiresAt: new Date("2026-12-22T12:00:00Z"),
    });
    expect(event.payload).toEqual({ invitationId: created.invitationId });
  });

  it("rejects a valid collaborator request without creating an invitation or delivery event", async () => {
    const actor = await actorFixture("COLLABORATOR");
    const response = await routes().invitation(
      request(
        `/api/v1/organizer/units/${actor.unit.id}/member-invitations`,
        "POST",
        actor.headers,
        { email: "invitee@example.test", role: "COLLABORATOR" },
      ),
      { params: Promise.resolve({ unitId: actor.unit.id }) },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ errorCode: "FORBIDDEN" });
    expect(await db.prisma.invitation.count()).toBe(0);
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it("serializes duplicate invites and replaces only expired invitations", async () => {
    const actor = await actorFixture();
    const responses = await Promise.all([invite(actor), invite(actor)]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.prisma.outboxEvent.count()).toBe(1);
    const old = await db.prisma.invitation.findFirstOrThrow();
    await db.prisma.invitation.update({ where: { id: old.id }, data: { expiresAt: now } });
    expect((await invite(actor)).status).toBe(201);
    expect(await db.prisma.invitation.count({ where: { id: old.id, status: "EXPIRED" } })).toBe(1);
    expect(await db.prisma.invitation.count({ where: { status: "PENDING" } })).toBe(1);
    expect(await db.prisma.outboxEvent.count()).toBe(2);
  });

  it("allows replacement at 60 seconds and rolls back replacement if outbox fails", async () => {
    const actor = await actorFixture();
    expect((await invite(actor)).status).toBe(201);
    const old = await db.prisma.invitation.findFirstOrThrow();
    await db.prisma.invitation.update({
      where: { id: old.id },
      data: { createdAt: new Date(now.getTime() - 59_000) },
    });
    expect((await invite(actor)).status).toBe(409);
    await db.prisma.invitation.update({
      where: { id: old.id },
      data: { createdAt: new Date(now.getTime() - 60_000) },
    });
    await db.prisma
      .$executeRaw`CREATE FUNCTION fail_reinvite_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'outbox failure'; END; $$`;
    await db.prisma
      .$executeRaw`CREATE TRIGGER fail_reinvite_outbox BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION fail_reinvite_outbox()`;
    try {
      expect((await invite(actor)).status).toBe(500);
      expect((await db.prisma.invitation.findUniqueOrThrow({ where: { id: old.id } })).status).toBe(
        "PENDING",
      );
    } finally {
      await db.prisma.$executeRaw`DROP TRIGGER fail_reinvite_outbox ON outbox_events`;
      await db.prisma.$executeRaw`DROP FUNCTION fail_reinvite_outbox()`;
    }
    expect((await invite(actor)).status).toBe(201);
    expect((await db.prisma.invitation.findUniqueOrThrow({ where: { id: old.id } })).status).toBe(
      "REVOKED",
    );
  });

  it.each(["PATCH", "DELETE"] as const)(
    "accepts non-UUID correlation ID for %s and verifies the audit hash",
    async (method) => {
      const actor = await actorFixture();
      const target = await actor.factories.user();
      await db.prisma.organizerMember.create({
        data: {
          organizerUnitId: actor.unit.id,
          userId: target.id,
          addedById: actor.user.id,
          role: "COLLABORATOR",
        },
      });
      const upper = target.id.toUpperCase();
      const context = { params: Promise.resolve({ unitId: actor.unit.id, userId: upper }) };
      const response = await (method === "PATCH" ? routes().patchMember : routes().deleteMember)(
        request(
          `/api/v1/organizer/units/${actor.unit.id}/members/${upper}`,
          method,
          { ...actor.headers, "x-correlation-id": "req_12345678" },
          method === "PATCH" ? { role: "LEAD" } : undefined,
        ),
        context,
      );
      expect(response.status).toBe(method === "PATCH" ? 200 : 204);
      const row = await db.prisma.auditLog.findFirstOrThrow();
      expect(row.correlationId).toBeNull();
      const { id, prevHash, rowHash, ...content } = row;
      expect(hashAuditRow(prevHash, canonicalAuditJson({ id, ...content }))).toBe(rowHash);
    },
  );

  it("normalizes an uppercase UUID correlation ID before hashing", async () => {
    const actor = await actorFixture();
    const target = await actor.factories.user();
    await db.prisma.organizerMember.create({
      data: {
        organizerUnitId: actor.unit.id,
        userId: target.id,
        addedById: actor.user.id,
        role: "COLLABORATOR",
      },
    });
    const response = await routes().patchMember(
      request(
        `/api/v1/organizer/units/${actor.unit.id}/members/${target.id}`,
        "PATCH",
        { ...actor.headers, "x-correlation-id": "ABCDEFAB-0000-4000-8000-0123456789AB" },
        { role: "LEAD" },
      ),
      { params: Promise.resolve({ unitId: actor.unit.id, userId: target.id }) },
    );
    expect(response.status).toBe(200);
    const { id, prevHash, rowHash, ...content } = await db.prisma.auditLog.findFirstOrThrow();
    expect(hashAuditRow(prevHash, canonicalAuditJson({ id, ...content }))).toBe(rowHash);
  });

  it("rolls back invitation creation when Outbox insertion fails", async () => {
    const actor = await actorFixture();
    await db.prisma
      .$executeRaw`CREATE FUNCTION fail_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'outbox failure'; END; $$`;
    await db.prisma
      .$executeRaw`CREATE TRIGGER fail_outbox BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION fail_outbox()`;
    try {
      expect((await invite(actor)).status).toBe(500);
      expect(await db.prisma.invitation.count()).toBe(0);
      expect(await db.prisma.outboxEvent.count()).toBe(0);
    } finally {
      await db.prisma.$executeRaw`DROP TRIGGER fail_outbox ON outbox_events`;
      await db.prisma.$executeRaw`DROP FUNCTION fail_outbox()`;
    }
  });

  it("does not create an invitation while the organizer unit is unapproved", async () => {
    const actor = await actorFixture();
    await db.prisma.organizerUnit.update({
      where: { id: actor.unit.id },
      data: { status: "PENDING" },
    });
    const response = await routes().invitation(
      request(
        `/api/v1/organizer/units/${actor.unit.id}/member-invitations`,
        "POST",
        actor.headers,
        { email: "invitee@example.test", role: "COLLABORATOR" },
      ),
      { params: Promise.resolve({ unitId: actor.unit.id }) },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ errorCode: "UNIT_NOT_APPROVED" });
    expect(await db.prisma.invitation.count()).toBe(0);
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it.each(["PATCH", "DELETE"] as const)(
    "forbids an active collaborator from API-80 %s without member or audit changes",
    async (method) => {
      const actor = await actorFixture("COLLABORATOR");
      const target = await actor.factories.user();
      await db.prisma.organizerMember.create({
        data: {
          organizerUnitId: actor.unit.id,
          userId: target.id,
          addedById: actor.user.id,
          role: "COLLABORATOR",
        },
      });
      const handler = method === "PATCH" ? routes().patchMember : routes().deleteMember;
      const response = await handler(
        request(
          `/api/v1/organizer/units/${actor.unit.id}/members/${target.id}`,
          method,
          actor.headers,
          method === "PATCH" ? { role: "LEAD" } : undefined,
        ),
        { params: Promise.resolve({ unitId: actor.unit.id, userId: target.id }) },
      );
      expect(response.status).toBe(403);
      expect(
        await db.prisma.organizerMember.findUniqueOrThrow({
          where: { organizerUnitId_userId: { organizerUnitId: actor.unit.id, userId: target.id } },
        }),
      ).toMatchObject({ role: "COLLABORATOR", revokedAt: null });
      expect(await db.prisma.auditLog.count()).toBe(0);
    },
  );

  it.each([
    "outside",
    "revoked",
    "PENDING",
    "NEEDS_INFO",
    "REJECTED",
    "no session",
    "CSRF",
    "suspended",
    "no consent",
  ] as const)("protects role changes and revocation for %s", async (reason) => {
    const actor = await actorFixture();
    const unitId = actor.unit.id;
    const userId = actor.user.id;
    const headers: Record<string, string> = { ...actor.headers };
    let code = "UNIT_NOT_APPROVED";
    let status = 403;
    switch (reason) {
      case "outside":
        Object.assign(headers, await sessionHeaders(await actor.factories.user()));
        code = "NOT_FOUND";
        status = 404;
        break;
      case "revoked":
        await db.prisma.organizerMember.updateMany({ where: { userId }, data: { revokedAt: now } });
        code = "NOT_FOUND";
        status = 404;
        break;
      case "no session":
        delete headers.cookie;
        code = "UNAUTHENTICATED";
        status = 401;
        break;
      case "CSRF":
        headers[CSRF_HEADER] = "bad";
        code = "CSRF_INVALID";
        break;
      case "suspended":
        await db.prisma.user.update({
          where: { id: userId },
          data: { accountStatus: "SUSPENDED" },
        });
        code = "ACCOUNT_SUSPENDED";
        break;
      case "no consent":
        await db.prisma.consentRecord.updateMany({ where: { userId }, data: { withdrawnAt: now } });
        code = "CONSENT_REQUIRED";
        break;
      default:
        await db.prisma.organizerUnit.update({
          where: { id: unitId },
          data: { status: reason, reviewNote: reason === "PENDING" ? null : "Review" },
        });
    }
    const before = await db.prisma.organizerMember.findMany();
    const path = `/api/v1/organizer/units/${unitId}/members/${userId}`;
    const context = { params: Promise.resolve({ unitId, userId }) };
    const responses = [
      await routes().patchMember(
        request(path, "PATCH", headers, { role: "COLLABORATOR" }),
        context,
      ),
      await routes().deleteMember(request(path, "DELETE", headers), context),
      await invite({ unit: actor.unit, headers }),
    ];
    for (const response of responses) {
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ errorCode: code });
    }
    expect(await db.prisma.organizerMember.findMany()).toEqual(before);
    expect(await db.prisma.auditLog.count()).toBe(0);
    expect(await db.prisma.invitation.count()).toBe(0);
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it("prevents two different leads from concurrently removing the last lead", async () => {
    const actor = await actorFixture();
    const second = await actor.factories.user();
    const unitId = actor.unit.id;
    await db.prisma.organizerMember.create({
      data: { organizerUnitId: unitId, userId: second.id, addedById: actor.user.id, role: "LEAD" },
    });
    const secondHeaders = await sessionHeaders(second);
    const results = await Promise.all([
      routes().patchMember(
        request(
          `/api/v1/organizer/units/${unitId}/members/${actor.user.id}`,
          "PATCH",
          actor.headers,
          { role: "COLLABORATOR" },
        ),
        { params: Promise.resolve({ unitId, userId: actor.user.id }) },
      ),
      routes().deleteMember(
        request(`/api/v1/organizer/units/${unitId}/members/${second.id}`, "DELETE", secondHeaders),
        { params: Promise.resolve({ unitId, userId: second.id }) },
      ),
    ]);
    expect([
      [200, 409],
      [409, 204],
    ]).toContainEqual(results.map((r) => r.status));
    expect(
      await db.prisma.organizerMember.count({
        where: { organizerUnitId: unitId, role: "LEAD", revokedAt: null },
      }),
    ).toBe(1);
    expect(await db.prisma.auditLog.count()).toBe(1);
  });

  it("keeps the final LEAD active when a sole lead attempts to demote themself", async () => {
    const actor = await actorFixture();
    const response = await routes().patchMember(
      request(
        `/api/v1/organizer/units/${actor.unit.id}/members/${actor.user.id}`,
        "PATCH",
        actor.headers,
        { role: "COLLABORATOR" },
      ),
      { params: Promise.resolve({ unitId: actor.unit.id, userId: actor.user.id }) },
    );
    expect(response.status).toBe(409);
    expect(
      await db.prisma.organizerMember.findUniqueOrThrow({
        where: {
          organizerUnitId_userId: { organizerUnitId: actor.unit.id, userId: actor.user.id },
        },
      }),
    ).toMatchObject({ role: "LEAD", revokedAt: null });
    expect(await db.prisma.auditLog.count()).toBe(0);
  });

  it("soft-revokes a member and writes the matching audit row", async () => {
    const actor = await actorFixture();
    const target = await actor.factories.user();
    await db.prisma.organizerMember.create({
      data: {
        organizerUnitId: actor.unit.id,
        userId: target.id,
        addedById: actor.user.id,
        role: "COLLABORATOR",
      },
    });
    const response = await routes().deleteMember(
      request(
        `/api/v1/organizer/units/${actor.unit.id}/members/${target.id}`,
        "DELETE",
        actor.headers,
      ),
      { params: Promise.resolve({ unitId: actor.unit.id, userId: target.id }) },
    );
    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(
      await db.prisma.organizerMember.findUniqueOrThrow({
        where: { organizerUnitId_userId: { organizerUnitId: actor.unit.id, userId: target.id } },
      }),
    ).toMatchObject({ revokedAt: now });
    expect(
      await db.prisma.auditLog.count({
        where: { action: "ORGANIZER_MEMBER_REVOKED", targetId: target.id },
      }),
    ).toBe(1);
  });

  it("writes the audit row in the role mutation transaction and rolls back on audit failure", async () => {
    const actor = await actorFixture();
    const target = await actor.factories.user();
    await db.prisma.organizerMember.create({
      data: {
        organizerUnitId: actor.unit.id,
        userId: target.id,
        addedById: actor.user.id,
        role: "LEAD",
      },
    });
    const route = routes().patchMember;
    const path = `/api/v1/organizer/units/${actor.unit.id}/members/${target.id}`;
    const context = { params: Promise.resolve({ unitId: actor.unit.id, userId: target.id }) };
    const changed = await route(
      request(path, "PATCH", actor.headers, { role: "COLLABORATOR" }),
      context,
    );
    expect(changed.status).toBe(200);
    expect(
      await db.prisma.auditLog.count({
        where: { action: "ORGANIZER_MEMBER_ROLE_CHANGED", targetId: target.id },
      }),
    ).toBe(1);
    const audit = await db.prisma.auditLog.findFirstOrThrow();
    expect(audit.prevHash).toBe("0".repeat(64));
    const { id, prevHash, rowHash, ...content } = audit;
    expect(hashAuditRow(prevHash, canonicalAuditJson({ id, ...content }))).toBe(rowHash);
    await expect(
      db.prisma.auditLog.update({ where: { id: audit.id }, data: { reason: "changed" } }),
    ).rejects.toThrow();
    await expect(db.prisma.auditLog.delete({ where: { id: audit.id } })).rejects.toThrow();

    await db.prisma.organizerMember.update({
      where: { organizerUnitId_userId: { organizerUnitId: actor.unit.id, userId: target.id } },
      data: { role: "LEAD" },
    });
    await db.prisma
      .$executeRaw`CREATE FUNCTION fail_t025_audit_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit failure'; END; $$`;
    await db.prisma
      .$executeRaw`CREATE TRIGGER audit_logs_test_failure BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION fail_t025_audit_insert()`;
    try {
      const failed = await route(
        request(path, "PATCH", actor.headers, { role: "COLLABORATOR" }),
        context,
      );
      expect(failed.status).toBe(500);
      expect(
        await db.prisma.organizerMember.findUniqueOrThrow({
          where: { organizerUnitId_userId: { organizerUnitId: actor.unit.id, userId: target.id } },
        }),
      ).toMatchObject({ role: "LEAD" });
      expect(await db.prisma.auditLog.count()).toBe(1);
    } finally {
      await db.prisma.$executeRaw`DROP TRIGGER audit_logs_test_failure ON audit_logs`;
      await db.prisma.$executeRaw`DROP FUNCTION fail_t025_audit_insert()`;
    }
  });

  it("serializes concurrent audit appends into one verifiable hash chain", async () => {
    const actor = await actorFixture();
    const targets = [await actor.factories.user(), await actor.factories.user()];
    await Promise.all(
      targets.map((target, index) =>
        db.prisma.$transaction((tx) =>
          appendOrganizerMemberAudit(tx, {
            actorId: actor.user.id,
            actorRole: "LEAD",
            action: "ORGANIZER_MEMBER_ROLE_CHANGED",
            targetId: target.id,
            correlationId: `018f0000-0000-7000-8000-00000000000${index + 4}`,
            beforeData: {
              organizerUnitId: "018f0000-0000-7000-8000-000000000010",
              role: "LEAD",
              revokedAt: null,
            },
            afterData: {
              organizerUnitId: "018f0000-0000-7000-8000-000000000010",
              role: "COLLABORATOR",
              revokedAt: null,
            },
            createdAt: now,
          }),
        ),
      ),
    );
    const rows = await db.prisma.auditLog.findMany({ orderBy: { id: "asc" } });
    expect(rows).toHaveLength(2);
    expect(rows[0]?.prevHash).toBe("0".repeat(64));
    expect(rows[1]?.prevHash).toBe(rows[0]?.rowHash);
    for (const row of rows) {
      const { id, prevHash, rowHash, ...content } = row;
      expect(hashAuditRow(prevHash, canonicalAuditJson({ id, ...content }))).toBe(rowHash);
    }
  });

  it("serializes concurrent demotions so the unit retains one active LEAD", async () => {
    const actor = await actorFixture();
    const second = await actor.factories.user();
    await db.prisma.organizerMember.create({
      data: {
        organizerUnitId: actor.unit.id,
        userId: second.id,
        addedById: actor.user.id,
        role: "LEAD",
      },
    });
    const route = routes().patchMember;
    const change = route(
      request(
        `/api/v1/organizer/units/${actor.unit.id}/members/${actor.user.id}`,
        "PATCH",
        actor.headers,
        { role: "COLLABORATOR" },
      ),
      { params: Promise.resolve({ unitId: actor.unit.id, userId: actor.user.id }) },
    );
    const results = await Promise.all([
      change,
      route(
        request(
          `/api/v1/organizer/units/${actor.unit.id}/members/${actor.user.id}`,
          "PATCH",
          actor.headers,
          { role: "COLLABORATOR" },
        ),
        { params: Promise.resolve({ unitId: actor.unit.id, userId: actor.user.id }) },
      ),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([200, 403]);
    expect(
      await db.prisma.organizerMember.count({
        where: { organizerUnitId: actor.unit.id, role: "LEAD", revokedAt: null },
      }),
    ).toBe(1);
  });
});
