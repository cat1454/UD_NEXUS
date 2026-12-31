import { randomUUID } from "node:crypto";
import { CONSENT_POLICY_VERSION, paginatedSchema } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { beforeAll, beforeEach, afterAll, describe, it, expect } from "vitest";
import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken, SESSION_COOKIE, CSRF_HEADER } from "@/lib/auth/session";
import { organizerUnitDeps } from "./deps";
import {
  createOrganizerUnitEndpoint,
  listOrganizerUnitsEndpoint,
  updateOrganizerUnitEndpoint,
  organizerUnitItemSchema,
} from "./endpoints";
import {
  createCreateOrganizerUnitHandler,
  createListOrganizerUnitsHandler,
  createUpdateOrganizerUnitHandler,
} from "./handlers";

const now = new Date("2026-12-15T12:00:00Z");
/** Không tính đơn vị quản lý do fixture tạo sẵn. */
const OWN_UNITS = { unitType: "CLUB" };
let db: IsolatedTestDatabase;
beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t025");
}, 120_000);
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

async function fixture() {
  const factories = createTestFactories(db.prisma);
  const university = await factories.university();
  const user = await factories.user();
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
  const headers = {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
  const parent = await factories.organizerUnit({
    universityId: university.id,
    unitType: "STUDENT_ASSOCIATION",
  });
  const body = {
    universityId: university.id,
    parentUnitId: parent.id,
    name: "Club",
    unitType: "CLUB",
    contactName: "Contact",
    contactEmail: "contact@example.test",
    evidenceUrl: "https://example.test/proof",
  };
  return { factories, user, university, headers, body };
}
function routes() {
  const deps = { ...organizerUnitDeps, prisma: () => db.prisma, now: () => now };
  return {
    post: apiRoute(createOrganizerUnitEndpoint, createCreateOrganizerUnitHandler(deps)),
    get: apiRoute(listOrganizerUnitsEndpoint, createListOrganizerUnitsHandler(deps)),
    patch: apiRoute(updateOrganizerUnitEndpoint, createUpdateOrganizerUnitHandler(deps)),
  };
}
function request(method: string, headers: Record<string, string>, body?: unknown, query = "") {
  return new Request("http://localhost/api/v1/organizer/units" + query, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const context = (unitId: string) => ({ params: Promise.resolve({ unitId }) });
async function submitted() {
  const f = await fixture();
  const response = await routes().post(request("POST", f.headers, f.body));
  expect(response.status).toBe(201);
  return { ...f, unit: organizerUnitItemSchema.parse(await response.json()) };
}

describe("organizer units on PostgreSQL", () => {
  it.each(["name", "unitType", "contactName", "contactEmail", "evidenceUrl"])(
    "updates only requested dossier field %s",
    async (field) => {
      const f = await submitted();
      const values: Record<string, string> = {
        name: "Renamed",
        unitType: "STUDENT_ASSOC_BRANCH",
        contactName: "New contact",
        contactEmail: "new@example.test",
        evidenceUrl: "http://example.test/new",
      };
      const otherUser = await f.factories.user();
      await db.prisma.organizerUnit.update({
        where: { id: f.unit.id },
        data: { status: "NEEDS_INFO", reviewNote: "Clarify", contactUserId: otherUser.id },
      });
      await db.prisma.organizerMember.updateMany({ data: { role: "COLLABORATOR" } });
      const response = await routes().patch(
        request("PATCH", f.headers, { [field]: values[field] }),
        context(f.unit.id),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        [field]: values[field],
        status: "PENDING",
        role: "COLLABORATOR",
      });
      expect(await db.prisma.organizerUnit.findUnique({ where: { id: f.unit.id } })).toMatchObject({
        contactUserId: otherUser.id,
      });
    },
  );

  it.each(["revoke", "review"])(
    "rechecks after a concurrent %s holding the database lock",
    async (operation) => {
      const f = await submitted();
      await db.prisma.organizerUnit.update({
        where: { id: f.unit.id },
        data: { status: "NEEDS_INFO", reviewNote: "Clarify" },
      });
      let signalLocked!: () => void;
      let release!: () => void;
      const locked = new Promise<void>((resolve) => {
        signalLocked = resolve;
      });
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      const writer = db.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM organizer_units WHERE id = ${f.unit.id}::uuid FOR UPDATE`;
        if (operation === "revoke") {
          await tx.organizerMember.updateMany({
            where: { organizerUnitId: f.unit.id },
            data: { revokedAt: now },
          });
        } else {
          await tx.organizerUnit.update({ where: { id: f.unit.id }, data: { status: "APPROVED" } });
        }
        signalLocked();
        await released;
      });
      await locked;
      const update = routes().patch(
        request("PATCH", f.headers, { name: "Should not change" }),
        context(f.unit.id),
      );
      release();
      await writer;
      expect((await update).status).toBe(operation === "revoke" ? 404 : 409);
      expect(await db.prisma.organizerUnit.findUnique({ where: { id: f.unit.id } })).toMatchObject({
        name: "Club",
      });
    },
  );
  it("rejects outsider ADMIN and suspended callers", async () => {
    const f = await submitted();
    const outsider = await fixture();
    await db.prisma.user.update({ where: { id: outsider.user.id }, data: { systemRole: "ADMIN" } });
    expect(
      (
        await routes().patch(
          request("PATCH", outsider.headers, { name: "Other" }),
          context(f.unit.id),
        )
      ).status,
    ).toBe(404);
    expect(await (await routes().get(request("GET", outsider.headers))).json()).toMatchObject({
      data: [],
      meta: { total: 0 },
    });
    await db.prisma.user.update({ where: { id: f.user.id }, data: { accountStatus: "SUSPENDED" } });
    expect((await routes().get(request("GET", f.headers))).status).toBe(403);
  });

  it.each(["PENDING", "APPROVED", "REJECTED"])("rejects PATCH from %s", async (status) => {
    const f = await submitted();
    await db.prisma.organizerUnit.update({
      where: { id: f.unit.id },
      data: { status, reviewNote: "Review" },
    });
    expect(
      (await routes().patch(request("PATCH", f.headers, { name: "Other" }), context(f.unit.id)))
        .status,
    ).toBe(409);
    expect(await db.prisma.organizerUnit.findUnique({ where: { id: f.unit.id } })).toMatchObject({
      name: "Club",
      status,
    });
  });

  it("rolls back PATCH fields and status on duplicate or missing university", async () => {
    const f = await submitted();
    await routes().post(request("POST", f.headers, { ...f.body, name: "Taken" }));
    await db.prisma.organizerUnit.update({
      where: { id: f.unit.id },
      data: { status: "NEEDS_INFO", reviewNote: "Clarify" },
    });
    expect(
      (await routes().patch(request("PATCH", f.headers, { name: "tAkEn" }), context(f.unit.id)))
        .status,
    ).toBe(409);
    expect(
      (
        await routes().patch(
          request("PATCH", f.headers, { universityId: randomUUID() }),
          context(f.unit.id),
        )
      ).status,
    ).toBe(404);
    expect(await db.prisma.organizerUnit.findUnique({ where: { id: f.unit.id } })).toMatchObject({
      name: "Club",
      status: "NEEDS_INFO",
      universityId: f.university.id,
    });
  });
  it("creates PENDING and creator LEAD atomically without changing systemRole", async () => {
    const f = await submitted();
    expect(f.unit).toMatchObject({ status: "PENDING", role: "LEAD" });
    expect(await db.prisma.organizerMember.findMany()).toMatchObject([
      { userId: f.user.id, role: "LEAD" },
    ]);
    expect(await db.prisma.user.findUnique({ where: { id: f.user.id } })).toMatchObject({
      systemRole: f.user.systemRole,
    });
  });
  it("allows one concurrent case-insensitive name and rejects missing university", async () => {
    const f = await fixture();
    const responses = await Promise.all(
      ["Club", "cLuB"].map((name) =>
        routes().post(request("POST", f.headers, { ...f.body, name })),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.prisma.organizerUnit.count({ where: OWN_UNITS })).toBe(1);
    expect(await db.prisma.organizerMember.count()).toBe(1);
    expect(
      (await routes().post(request("POST", f.headers, { ...f.body, universityId: randomUUID() })))
        .status,
    ).toBe(404);
  });
  it("preserves review metadata and requires evidence on legacy dossiers", async () => {
    const f = await submitted();
    await db.prisma.organizerUnit.update({
      where: { id: f.unit.id },
      data: {
        status: "NEEDS_INFO",
        reviewNote: "Add proof",
        reviewedById: f.user.id,
        reviewedAt: now,
        evidenceUrl: null,
      },
    });
    expect(
      (await routes().patch(request("PATCH", f.headers, { name: "Changed" }), context(f.unit.id)))
        .status,
    ).toBe(400);
    expect(await db.prisma.organizerUnit.findUnique({ where: { id: f.unit.id } })).toMatchObject({
      name: "Club",
      status: "NEEDS_INFO",
    });
    const response = await routes().patch(
      request("PATCH", f.headers, { evidenceUrl: f.body.evidenceUrl }),
      context(f.unit.id),
    );
    expect(response.status).toBe(200);
    expect(await db.prisma.organizerUnit.findUnique({ where: { id: f.unit.id } })).toMatchObject({
      status: "PENDING",
      reviewedById: f.user.id,
      reviewedAt: now,
      reviewNote: "Add proof",
    });
  });
  it("allows collaborator resubmission once, keeps omitted evidence and denies revoked access", async () => {
    const f = await submitted();
    await db.prisma.organizerMember.updateMany({ data: { role: "COLLABORATOR" } });
    await db.prisma.organizerUnit.update({
      where: { id: f.unit.id },
      data: { status: "NEEDS_INFO", reviewNote: "Clarify" },
    });
    const responses = await Promise.all(
      ["A", "B"].map((name) =>
        routes().patch(request("PATCH", f.headers, { name }), context(f.unit.id)),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await db.prisma.organizerUnit.findUnique({ where: { id: f.unit.id } })).toMatchObject({
      evidenceUrl: f.body.evidenceUrl,
    });
    await db.prisma.organizerMember.updateMany({ data: { revokedAt: now } });
    expect(
      (await routes().patch(request("PATCH", f.headers, { name: "C" }), context(f.unit.id))).status,
    ).toBe(404);
    expect(await (await routes().get(request("GET", f.headers))).json()).toMatchObject({
      data: [],
      meta: { total: 0 },
    });
  });
  it("paginates only active memberships with stable ties", async () => {
    const f = await submitted();
    const second = await routes().post(request("POST", f.headers, { ...f.body, name: "Second" }));
    expect(second.status).toBe(201);
    await db.prisma.organizerUnit.updateMany({ data: { createdAt: now } });
    const expected = await db.prisma.organizerUnit.findMany({
      where: OWN_UNITS,
      orderBy: { id: "desc" },
    });
    for (const page of [1, 2, 3]) {
      const data = paginatedSchema(organizerUnitItemSchema).parse(
        await (
          await routes().get(request("GET", f.headers, undefined, `?size=1&page=${page}`))
        ).json(),
      );
      expect(data.meta.total).toBe(2);
      expect(data.data.map((u: { id: string }) => u.id)).toEqual(
        expected.slice(page - 1, page).map((u) => u.id),
      );
    }
  });
  it("rejects unauthenticated, CSRF and withdrawn consent without writes", async () => {
    const f = await fixture();
    expect((await routes().post(request("POST", {}, f.body))).status).toBe(401);
    expect(
      (await routes().post(request("POST", { ...f.headers, [CSRF_HEADER]: "bad" }, f.body))).status,
    ).toBe(403);
    await db.prisma.consentRecord.updateMany({ data: { withdrawnAt: now } });
    expect((await routes().post(request("POST", f.headers, f.body))).status).toBe(403);
    expect(await db.prisma.organizerUnit.count({ where: OWN_UNITS })).toBe(0);
  });
  it("rolls back a unit if inserting its creator membership fails", async () => {
    const f = await fixture();
    await db.prisma.$executeRawUnsafe(
      "CREATE FUNCTION reject_member() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure'; END $$",
    );
    await db.prisma.$executeRawUnsafe(
      "CREATE TRIGGER reject_member BEFORE INSERT ON organizer_members FOR EACH ROW EXECUTE FUNCTION reject_member()",
    );
    try {
      expect((await routes().post(request("POST", f.headers, f.body))).status).toBe(500);
      expect(await db.prisma.organizerUnit.count({ where: OWN_UNITS })).toBe(0);
    } finally {
      await db.prisma.$executeRawUnsafe("DROP TRIGGER reject_member ON organizer_members");
      await db.prisma.$executeRawUnsafe("DROP FUNCTION reject_member()");
    }
  });
});
