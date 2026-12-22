import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken, CSRF_HEADER, SESSION_COOKIE } from "@/lib/auth/session";
import { requireSession } from "@/lib/auth/guard";
import { createJudgeInvitationsEndpoint } from "./create-judge-contract";
import { createJudgeInvitationsHandler } from "./create-judge";

const now = new Date("2026-12-17T12:00:00.000Z");
let db: IsolatedTestDatabase;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t061_judge_inv");
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => db?.drop());

async function actorFixture(withMembership: boolean) {
  const factories = createTestFactories(db.prisma);
  const university = await factories.university();
  const actor = await factories.user();
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: university.id,
      name: `Approved unit ${actor.id}`,
      unitType: "CLUB",
      status: "APPROVED",
      contactUserId: actor.id,
      contactName: "Contact",
      contactEmail: actor.email,
      members: withMembership
        ? { create: { userId: actor.id, addedById: actor.id, role: "COLLABORATOR" } }
        : undefined,
    },
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: actor.id,
  });
  if (withMembership) {
    await db.prisma.competitionOrganizer.create({
      data: { competitionId: competition.id, userId: actor.id, role: "COLLABORATOR" },
    });
  }
  const session = await createSession(db.prisma, {
    userId: actor.id,
    systemRole: actor.systemRole,
    userAgent: "vitest",
    now,
  });
  await db.prisma.consentRecord.create({
    data: {
      userId: actor.id,
      purpose: "CORE_PROCESSING",
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: now,
    },
  });
  return {
    actor,
    competition,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: deriveCsrfToken(session.token),
      "content-type": "application/json",
    },
  };
}

function route() {
  return apiRoute(
    createJudgeInvitationsEndpoint,
    createJudgeInvitationsHandler({
      prisma: () => db.prisma,
      now: () => now,
      session: requireSession,
    }),
  );
}

function request(
  competitionId: string,
  headers: Record<string, string>,
  emails = ["judge@example.test"],
) {
  return route()(
    new Request(
      `http://localhost/api/v1/organizer/competitions/${competitionId}/judge-invitations`,
      { method: "POST", headers, body: JSON.stringify({ emails }) },
    ),
    { params: Promise.resolve({ competitionId }) },
  );
}

describe("API-96 create JUDGE invitation on PostgreSQL", () => {
  it("writes the invitation and delivery event in one transaction", async () => {
    const actor = await actorFixture(true);
    const response = await request(actor.competition.id, actor.headers);
    expect(response.status).toBe(201);
    const body = (await response.json()) as { invitations: { invitationId: string }[] };
    const invitation = await db.prisma.invitation.findUniqueOrThrow({
      where: { id: body.invitations[0]!.invitationId },
    });
    expect(invitation).toMatchObject({
      kind: "JUDGE",
      competitionId: actor.competition.id,
      organizerUnitId: null,
      email: "judge@example.test",
      status: "PENDING",
    });
    expect(
      await db.prisma.outboxEvent.findFirst({ where: { aggregateId: invitation.id } }),
    ).toMatchObject({ eventType: "SEND_JUDGE_INVITATION", status: "PENDING" });
  });

  it("hides competitions outside the caller's live BTC scope", async () => {
    const actor = await actorFixture(false);
    const response = await request(actor.competition.id, actor.headers);
    expect(response.status).toBe(404);
    expect(await db.prisma.invitation.count()).toBe(0);
  });

  it("serializes concurrent duplicate requests and creates only one invitation", async () => {
    const actor = await actorFixture(true);
    const responses = await Promise.all([
      request(actor.competition.id, actor.headers),
      request(actor.competition.id, actor.headers),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(await db.prisma.invitation.count({ where: { kind: "JUDGE" } })).toBe(1);
    expect(
      await db.prisma.outboxEvent.count({ where: { eventType: "SEND_JUDGE_INVITATION" } }),
    ).toBe(1);
  });

  it("rolls back the invitation if the outbox write fails", async () => {
    const actor = await actorFixture(true);
    await db.prisma
      .$executeRaw`CREATE FUNCTION fail_judge_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'outbox failure'; END; $$`;
    await db.prisma
      .$executeRaw`CREATE TRIGGER fail_judge_outbox BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION fail_judge_outbox()`;
    try {
      const response = await request(actor.competition.id, actor.headers);
      expect(response.status).toBe(500);
      expect(await db.prisma.invitation.count({ where: { kind: "JUDGE" } })).toBe(0);
    } finally {
      await db.prisma.$executeRaw`DROP TRIGGER fail_judge_outbox ON outbox_events`;
      await db.prisma.$executeRaw`DROP FUNCTION fail_judge_outbox()`;
    }
  });
});
