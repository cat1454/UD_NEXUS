import { createHash, randomBytes } from "node:crypto";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { invitationApiRoute } from "./privacy";
import { apiRoute } from "@/lib/api/route";
import { acceptOrganizerInvitationEndpoint, acceptReceivedInvitationEndpoint } from "./endpoints";
import {
  createAcceptOrganizerInvitationHandler,
  createAcceptReceivedInvitationHandler,
} from "./accept";
import { listReceivedInvitations } from "./received";
import { requireSession } from "@/lib/auth/guard";
import { createSession, deriveCsrfToken, CSRF_HEADER, SESSION_COOKIE } from "@/lib/auth/session";
import { createUuidV7 } from "./credentials";
import { findAccessGrants } from "@ud-nexus/db";

const now = new Date("2026-12-15T12:00:00Z");
let db: IsolatedTestDatabase;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t025_invite");
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => db?.drop());

async function fixture(clock = () => now) {
  const factories = createTestFactories(db.prisma);
  const university = await factories.university();
  const inviter = await factories.user();
  const recipient = await factories.user({ email: "invitee@example.test" });
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: university.id,
      name: "Approved unit",
      unitType: "CLUB",
      contactUserId: inviter.id,
      contactName: "Lead",
      contactEmail: inviter.email,
      evidenceUrl: "https://example.test/proof",
      status: "APPROVED",
      members: { create: { userId: inviter.id, addedById: inviter.id, role: "LEAD" } },
    },
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: inviter.id,
  });
  const invitationId = createUuidV7(now);
  const rawToken = randomBytes(32).toString("base64url");
  const credentials = { rawToken, tokenHash: createHash("sha256").update(rawToken).digest("hex") };
  const invitation = await db.prisma.invitation.create({
    data: {
      id: invitationId,
      kind: "ORGANIZER_MEMBER",
      organizerUnitId: unit.id,
      email: recipient.email,
      memberRole: "COLLABORATOR",
      tokenHash: credentials.tokenHash,
      invitedById: inviter.id,
      createdAt: now,
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
    },
  });
  const session = await createSession(db.prisma, {
    userId: recipient.id,
    systemRole: recipient.systemRole,
    userAgent: "vitest",
    now,
  });
  await db.prisma.consentRecord.create({
    data: {
      userId: recipient.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  const route = invitationApiRoute(
    acceptOrganizerInvitationEndpoint,
    createAcceptOrganizerInvitationHandler({
      prisma: () => db.prisma,
      now: clock,
      session: requireSession,
    }),
  );
  const headers = {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
  };
  const request = (rawToken = credentials.rawToken) =>
    new Request(`http://localhost/api/v1/invitations/${rawToken}/accept`, {
      method: "POST",
      headers,
    });
  const context = (rawToken = credentials.rawToken) => ({
    params: Promise.resolve({ token: rawToken }),
  });
  return {
    db: db.prisma,
    invitation,
    recipient,
    unit,
    competition,
    request,
    context,
    route,
    token: credentials.rawToken,
  };
}

describe("API-81 accept on PostgreSQL", () => {
  it("claims once and creates the invited organizer membership", async () => {
    const f = await fixture();
    const response = await f.route(f.request(), f.context());
    expect(response.status).toBe(200);
    expect((await response.text()).includes(f.token)).toBe(false);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(
      await f.db.invitation.findUniqueOrThrow({ where: { id: f.invitation.id } }),
    ).toMatchObject({
      status: "ACCEPTED",
      acceptedById: f.recipient.id,
      acceptedAt: now,
    });
    expect(
      await f.db.organizerMember.findUniqueOrThrow({
        where: { organizerUnitId_userId: { organizerUnitId: f.unit.id, userId: f.recipient.id } },
      }),
    ).toMatchObject({ role: "COLLABORATOR", addedById: f.invitation.invitedById });
  });

  it("accepts a JUDGE invitation and grants only its competition without adding BTC membership", async () => {
    const f = await fixture();
    const judgeToken = randomBytes(32).toString("base64url");
    const invitationId = createUuidV7(now);
    const judgeInvitation = await f.db.invitation.create({
      data: {
        id: invitationId,
        kind: "JUDGE",
        competitionId: f.competition.id,
        email: f.recipient.email,
        tokenHash: createHash("sha256").update(judgeToken).digest("hex"),
        invitedById: f.invitation.invitedById,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      },
    });
    const responses = await Promise.all([
      f.route(f.request(judgeToken), f.context(judgeToken)),
      f.route(f.request(judgeToken), f.context(judgeToken)),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(
      await f.db.invitation.findUniqueOrThrow({ where: { id: judgeInvitation.id } }),
    ).toMatchObject({
      kind: "JUDGE",
      status: "ACCEPTED",
      acceptedById: f.recipient.id,
    });
    expect(await findAccessGrants(f.db, f.recipient.id)).toMatchObject({
      judgeCompetitionIds: [f.competition.id],
    });
    expect(await f.db.organizerMember.count({ where: { userId: f.recipient.id } })).toBe(0);
  });

  it.each([
    "wrong recipient",
    "unknown",
    "expired",
    "revoked",
    "already a member",
    "revoked member",
  ])("returns the same private error for %s without granting access", async (reason) => {
    const f = await fixture();
    const where = { id: f.invitation.id };
    if (reason === "wrong recipient")
      await f.db.invitation.update({ where, data: { email: "other@example.test" } });
    if (reason === "unknown")
      await f.db.invitation.update({ where, data: { tokenHash: "0".repeat(64) } });
    if (reason === "expired") await f.db.invitation.update({ where, data: { expiresAt: now } });
    if (reason === "revoked")
      await f.db.invitation.update({ where, data: { status: "REVOKED", revokedAt: now } });
    if (reason.endsWith("member"))
      await f.db.organizerMember.create({
        data: {
          organizerUnitId: f.unit.id,
          userId: f.recipient.id,
          role: "LEAD",
          addedById: f.invitation.invitedById,
          revokedAt: reason === "revoked member" ? now : null,
        },
      });
    const members = () => f.db.organizerMember.findMany({ where: { userId: f.recipient.id } });
    const before = await members();
    const response = await f.route(f.request(), f.context());
    expect(response.status).toBe(409);
    const body = await response.text();
    expect(JSON.stringify([body, [...response.headers]]).includes(f.token)).toBe(false);
    expect(JSON.parse(body)).toMatchObject({ errorCode: "INVITATION_INVALID" });
    expect(await members()).toEqual(before);
    expect(await f.db.invitation.findUniqueOrThrow({ where })).toMatchObject({
      acceptedAt: null,
      acceptedById: null,
    });
  });

  it("rechecks expiration at claim time after a real row lock", async () => {
    let time = now;
    const f = await fixture(() => time);
    const response = await f.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM invitations WHERE id = ${f.invitation.id}::uuid FOR UPDATE`;
      const pending = f.route(f.request(), f.context());
      await vi.waitFor(
        async () => {
          const [row] = await tx.$queryRaw<{ waiting: boolean }[]>`
          SELECT EXISTS (
            SELECT 1 FROM pg_locks
            WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))
          ) AS waiting
        `;
          expect(row?.waiting).toBe(true);
        },
        { timeout: 3000 },
      );
      time = f.invitation.expiresAt;
      return { pending };
    });
    expect((await response.pending).status).toBe(409);
    expect(
      await f.db.invitation.findUniqueOrThrow({ where: { id: f.invitation.id } }),
    ).toMatchObject({ status: "PENDING", acceptedAt: null });
    expect(await f.db.organizerMember.count({ where: { userId: f.recipient.id } })).toBe(0);
  });

  it("rolls back the claim on membership failure and keeps the token out of 500 logs", async () => {
    const f = await fixture();
    await f.db
      .$executeRaw`CREATE FUNCTION fail_member() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'member failure'; END; $$`;
    await f.db
      .$executeRaw`CREATE TRIGGER fail_member BEFORE INSERT ON organizer_members FOR EACH ROW EXECUTE FUNCTION fail_member()`;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await f.route(f.request(), f.context());
      expect(response.status).toBe(500);
      expect(error).toHaveBeenCalled();
      const output = JSON.stringify([
        await response.text(),
        [...response.headers],
        warn.mock.calls,
        error.mock.calls,
      ]);
      expect(output.includes(f.token)).toBe(false);
      expect(output.includes(f.recipient.email)).toBe(false);
      expect(
        await f.db.invitation.findUniqueOrThrow({ where: { id: f.invitation.id } }),
      ).toMatchObject({ status: "PENDING", acceptedById: null, acceptedAt: null });
      expect(await f.db.organizerMember.count({ where: { userId: f.recipient.id } })).toBe(0);
    } finally {
      warn.mockRestore();
      error.mockRestore();
      await f.db.$executeRaw`DROP TRIGGER fail_member ON organizer_members`;
      await f.db.$executeRaw`DROP FUNCTION fail_member()`;
    }
  });

  it("serializes concurrent accepts so only one can claim the token", async () => {
    const f = await fixture();
    const responses = await Promise.all([
      f.route(f.request(), f.context()),
      f.route(f.request(), f.context()),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(
      await f.db.organizerMember.count({
        where: { organizerUnitId: f.unit.id, userId: f.recipient.id },
      }),
    ).toBe(1);
  });
});

describe("API-204: nhận lời mời trong ứng dụng", () => {
  async function receivedFixture() {
    const f = await fixture();
    const route = apiRoute(
      acceptReceivedInvitationEndpoint,
      createAcceptReceivedInvitationHandler({
        prisma: () => db.prisma,
        now: () => now,
        session: requireSession,
      }),
    );
    const accept = (invitationId: string, headers = f.request().headers) =>
      route(
        new Request(`http://localhost/api/v1/me/invitations/${invitationId}/accept`, {
          method: "POST",
          headers,
        }),
        { params: Promise.resolve({ invitationId }) },
      );
    const list = () => listReceivedInvitations(db.prisma, f.recipient.id, now);
    return { ...f, accept, list };
  }

  it("liệt kê lời mời đang chờ gửi tới mình và nhận đúng một lần, không cần token", async () => {
    const f = await receivedFixture();
    expect(await f.list()).toEqual([
      {
        id: f.invitation.id,
        kind: "ORGANIZER_MEMBER",
        targetName: "Approved unit",
        expiresAt: f.invitation.expiresAt.toISOString(),
      },
    ]);

    const responses = await Promise.all([f.accept(f.invitation.id), f.accept(f.invitation.id)]);

    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await f.list()).toEqual([]);
    expect(
      await f.db.organizerMember.findMany({ where: { userId: f.recipient.id } }),
    ).toMatchObject([{ organizerUnitId: f.unit.id, role: "COLLABORATOR" }]);
  });

  it("nhận lời mời gửi tới email trường của mình", async () => {
    const f = await receivedFixture();
    await f.db.user.update({
      where: { id: f.recipient.id },
      data: { schoolEmail: "invitee@school.test" },
    });
    await f.db.invitation.update({
      where: { id: f.invitation.id },
      data: { email: "invitee@school.test" },
    });
    expect(await f.list()).toHaveLength(1);
    expect((await f.accept(f.invitation.id)).status).toBe(200);
  });

  it.each(["của người khác", "hết hạn", "đã thu hồi"])(
    "lời mời %s không hiện và không nhận được",
    async (reason) => {
      const f = await receivedFixture();
      await f.db.invitation.update({
        where: { id: f.invitation.id },
        data:
          reason === "của người khác"
            ? { email: "other@example.test" }
            : reason === "hết hạn"
              ? { expiresAt: now }
              : { status: "REVOKED", revokedAt: now },
      });
      expect(await f.list()).toEqual([]);
      const response = await f.accept(f.invitation.id);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ errorCode: "INVITATION_INVALID" });
      expect(await f.db.organizerMember.count({ where: { userId: f.recipient.id } })).toBe(0);
    },
  );

  it("từ chối khi thiếu CSRF", async () => {
    const f = await receivedFixture();
    const headers = f.request().headers;
    headers.delete(CSRF_HEADER);
    expect((await f.accept(f.invitation.id, headers)).status).toBe(403);
    expect(await f.list()).toHaveLength(1);
  });
});
