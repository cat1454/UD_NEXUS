import { createHash, randomBytes } from "node:crypto";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { requirePrincipal, requireSession } from "@/lib/auth/guard";
import { createSession, deriveCsrfToken, SESSION_COOKIE } from "@/lib/auth/session";
import { createAcceptOrganizerInvitationHandler } from "@/lib/invitations/accept";
import { createMentorInvitationsHandler } from "@/lib/invitations/create-mentor";
import { createMentorInvitationsEndpoint } from "@/lib/invitations/create-mentor-contract";
import { acceptOrganizerInvitationEndpoint } from "@/lib/invitations/endpoints";
import { invitationApiRoute } from "@/lib/invitations/privacy";
import { revokeJudgeInvitationEndpoint } from "@/lib/judging/revoke-endpoint";
import { createRevokeJudgeInvitationHandler } from "@/lib/judging/revoke-handler";
import { configureRoundMentoringEndpoint, listCompetitionMentorsEndpoint } from "./endpoints";
import {
  createConfigureRoundMentoringHandler,
  createListCompetitionMentorsHandler,
} from "./handlers";

const NOW = new Date("2026-12-22T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;
let db: TestDatabase;
let prisma: PrismaClient;

beforeAll(async () => {
  db = await createTestDatabase("it_t092_mentoring");
  prisma = db.prisma;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

const configureMentoring = apiRoute(
  configureRoundMentoringEndpoint,
  createConfigureRoundMentoringHandler({
    prisma: () => prisma,
    now: () => NOW,
    principal: async (client, request, now) =>
      (await requirePrincipal(client, request, now)).principal,
  }),
);

const listMentors = apiRoute(
  listCompetitionMentorsEndpoint,
  createListCompetitionMentorsHandler({
    prisma: () => prisma,
    now: () => NOW,
    principal: async (client, request, now) =>
      (await requirePrincipal(client, request, now)).principal,
  }),
);

const inviteMentors = apiRoute(
  createMentorInvitationsEndpoint,
  createMentorInvitationsHandler({
    prisma: () => prisma,
    now: () => NOW,
    session: requireSession,
  }),
);

const acceptInvitation = invitationApiRoute(
  acceptOrganizerInvitationEndpoint,
  createAcceptOrganizerInvitationHandler({
    prisma: () => prisma,
    now: () => NOW,
    session: requireSession,
  }),
);

const revokeInvitation = apiRoute(
  revokeJudgeInvitationEndpoint,
  createRevokeJudgeInvitationHandler({
    prisma: () => prisma,
    now: () => NOW,
    session: requireSession,
  }),
);

async function makeSessionHeaders(user: { id: string; systemRole: string }, withCsrf = true) {
  const session = await createSession(prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    now: NOW,
    userAgent: "vitest",
  });
  const headers: Record<string, string> = {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    "content-type": "application/json",
  };
  if (withCsrf) {
    headers["x-csrf-token"] = deriveCsrfToken(session.token);
  }
  return headers;
}

describe("T-092 mentoring lifecycle on PostgreSQL", () => {
  it("API-94 updates round mentoring configuration and appends audit log", async () => {
    const factories = createTestFactories(prisma);
    const actor = await factories.user();
    const unit = await factories.organizerUnit({ contactUserId: actor.id });
    await prisma.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: actor.id, role: "LEAD" },
    });
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: actor.id,
    });
    const round = await prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Round 1",
        opensAt: NOW,
        submissionDeadline: new Date(NOW.getTime() + 24 * HOUR_MS),
      },
    });
    const headers = await makeSessionHeaders(actor);

    const enableRes = await configureMentoring(
      new Request(`https://nexus.test/api/v1/organizer/rounds/${round.id}/mentoring`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ enabled: true, maxSessionsPerTeam: 2 }),
      }),
      { params: Promise.resolve({ roundId: round.id }) },
    );
    expect(enableRes.status).toBe(200);
    expect(await enableRes.json()).toEqual({
      roundId: round.id,
      mentoringEnabled: true,
      maxSessionsPerTeam: 2,
    });

    const auditCount = await prisma.auditLog.count({
      where: { targetId: round.id, action: "ROUND_MENTORING_UPDATED" },
    });
    expect(auditCount).toBe(1);

    const disableRes = await configureMentoring(
      new Request(`https://nexus.test/api/v1/organizer/rounds/${round.id}/mentoring`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ enabled: false, maxSessionsPerTeam: null }),
      }),
      { params: Promise.resolve({ roundId: round.id }) },
    );
    expect(disableRes.status).toBe(200);
    expect(await disableRes.json()).toEqual({
      roundId: round.id,
      mentoringEnabled: false,
      maxSessionsPerTeam: null,
    });
  });

  it("runs invite -> accept -> grant -> upcoming/in-progress/past booking checks -> revoke -> drop grant", async () => {
    const factories = createTestFactories(prisma);
    const actor = await factories.user();
    const mentor = await factories.user();
    await factories.consentRecord({
      userId: actor.id,
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: NOW,
    });
    await factories.consentRecord({
      userId: mentor.id,
      policyVersion: CONSENT_POLICY_VERSION,
      grantedAt: NOW,
    });
    const unit = await factories.organizerUnit({ contactUserId: actor.id });
    await prisma.organizerMember.create({
      data: { organizerUnitId: unit.id, userId: actor.id, role: "LEAD" },
    });
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: actor.id,
    });
    const round = await prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Round 1",
        opensAt: NOW,
        submissionDeadline: new Date(NOW.getTime() + 24 * HOUR_MS),
      },
    });
    const team = await prisma.team.create({
      data: { competitionId: competition.id, name: "Team Mentor", source: "DIRECT" },
    });

    const actorHeaders = await makeSessionHeaders(actor);
    const mentorHeaders = await makeSessionHeaders(mentor);

    // 1. Invite mentor (API-95)
    const inviteRes = await inviteMentors(
      new Request(
        `https://nexus.test/api/v1/organizer/competitions/${competition.id}/mentor-invitations`,
        {
          method: "POST",
          headers: actorHeaders,
          body: JSON.stringify({ emails: [mentor.email.toLowerCase()] }),
        },
      ),
      { params: Promise.resolve({ competitionId: competition.id }) },
    );
    expect(inviteRes.status, await inviteRes.clone().text()).toBe(201);
    const inviteJson = (await inviteRes.json()) as {
      invitations: { invitationId: string; kind: string; status: string }[];
    };
    const invitationId = inviteJson.invitations[0]!.invitationId;
    expect(inviteJson.invitations[0]).toMatchObject({ kind: "MENTOR", status: "PENDING" });
    expect(
      await prisma.outboxEvent.count({
        where: { aggregateId: invitationId, eventType: "SEND_MENTOR_INVITATION" },
      }),
    ).toBe(1);

    // Before acceptance, mentor has no grant for the competition.
    expect((await findAccessGrants(prisma, mentor.id)).mentorCompetitionIds).not.toContain(
      competition.id,
    );

    // Simulate worker setting one-time token hash before delivery.
    const rawToken = randomBytes(32).toString("base64url");
    await prisma.invitation.update({
      where: { id: invitationId },
      data: { tokenHash: createHash("sha256").update(rawToken).digest("hex") },
    });

    // 2. Accept invitation (API-81)
    const acceptRes = await acceptInvitation(
      new Request(`https://nexus.test/api/v1/invitations/${rawToken}/accept`, {
        method: "POST",
        headers: mentorHeaders,
      }),
      { params: Promise.resolve({ token: rawToken }) },
    );
    expect(acceptRes.status).toBe(200);
    expect(await acceptRes.json()).toEqual({ accepted: true });

    // After acceptance, findAccessGrants returns the competition in mentorCompetitionIds.
    expect((await findAccessGrants(prisma, mentor.id)).mentorCompetitionIds).toContain(
      competition.id,
    );

    // Seed slots covering: upcoming, in-progress, finished, DONE history, and unbooked.
    const upcomingSlot = await prisma.mentorSlot.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        mentorId: mentor.id,
        startsAt: new Date(NOW.getTime() + HOUR_MS),
        endsAt: new Date(NOW.getTime() + 2 * HOUR_MS),
      },
    });
    const inProgressSlot = await prisma.mentorSlot.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        mentorId: mentor.id,
        startsAt: new Date(NOW.getTime() - HOUR_MS / 2),
        endsAt: new Date(NOW.getTime() + HOUR_MS / 2),
      },
    });
    const pastSlot = await prisma.mentorSlot.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        mentorId: mentor.id,
        startsAt: new Date(NOW.getTime() - 3 * HOUR_MS),
        endsAt: new Date(NOW.getTime() - 2 * HOUR_MS),
      },
    });
    const doneSlot = await prisma.mentorSlot.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        mentorId: mentor.id,
        startsAt: new Date(NOW.getTime() - 5 * HOUR_MS),
        endsAt: new Date(NOW.getTime() - 4 * HOUR_MS),
      },
    });
    const unbookedSlot = await prisma.mentorSlot.create({
      data: {
        competitionId: competition.id,
        roundId: round.id,
        mentorId: mentor.id,
        startsAt: new Date(NOW.getTime() + 3 * HOUR_MS),
        endsAt: new Date(NOW.getTime() + 4 * HOUR_MS),
      },
    });

    const upcomingBooking = await prisma.mentorBooking.create({
      data: {
        slotId: upcomingSlot.id,
        teamId: team.id,
        roundId: round.id,
        status: "BOOKED",
        bookedById: actor.id,
      },
    });
    await prisma.mentorBooking.create({
      data: {
        slotId: inProgressSlot.id,
        teamId: team.id,
        roundId: round.id,
        status: "BOOKED",
        bookedById: actor.id,
      },
    });
    await prisma.mentorBooking.create({
      data: {
        slotId: pastSlot.id,
        teamId: team.id,
        roundId: round.id,
        status: "BOOKED",
        bookedById: actor.id,
      },
    });
    const doneBooking = await prisma.mentorBooking.create({
      data: {
        slotId: doneSlot.id,
        teamId: team.id,
        roundId: round.id,
        status: "DONE",
        bookedById: actor.id,
      },
    });

    // 3. API-169 counts ONLY the not-yet-started BOOKED session (startsAt > now).
    const listWithUpcomingRes = await listMentors(
      new Request(`https://nexus.test/api/v1/organizer/competitions/${competition.id}/mentors`, {
        headers: actorHeaders,
      }),
      { params: Promise.resolve({ competitionId: competition.id }) },
    );
    expect(listWithUpcomingRes.status).toBe(200);
    expect(await listWithUpcomingRes.json()).toEqual([
      {
        invitationId,
        mentorId: mentor.id,
        name: mentor.fullName,
        invitationStatus: "ACCEPTED",
        upcomingBookingCount: 1,
      },
    ]);

    // 4. API-168 blocks revoke while the upcoming BOOKED session exists.
    const blockedRevokeRes = await revokeInvitation(
      new Request(
        `https://nexus.test/api/v1/organizer/competitions/${competition.id}/invitations/${invitationId}/revoke`,
        {
          method: "POST",
          headers: actorHeaders,
          body: JSON.stringify({ reason: "Thử rút khi còn lịch sắp tới" }),
        },
      ),
      { params: Promise.resolve({ competitionId: competition.id, invitationId }) },
    );
    expect(blockedRevokeRes.status).toBe(409);

    // 5. Cancel the upcoming booking; in-progress, past BOOKED, and DONE remain.
    await prisma.mentorBooking.update({
      where: { id: upcomingBooking.id },
      data: { status: "CANCELLED" },
    });

    const listAfterCancelRes = await listMentors(
      new Request(`https://nexus.test/api/v1/organizer/competitions/${competition.id}/mentors`, {
        headers: actorHeaders,
      }),
      { params: Promise.resolve({ competitionId: competition.id }) },
    );
    expect(listAfterCancelRes.status).toBe(200);
    expect(await listAfterCancelRes.json()).toMatchObject([{ upcomingBookingCount: 0 }]);

    // 6. API-168 now succeeds: cancels unbooked + cancelled-only slots, preserves DONE history,
    // writes MENTOR_REMOVED audit, and revokes grant immediately.
    const revokeRes = await revokeInvitation(
      new Request(
        `https://nexus.test/api/v1/organizer/competitions/${competition.id}/invitations/${invitationId}/revoke`,
        {
          method: "POST",
          headers: actorHeaders,
          body: JSON.stringify({ reason: "Hoàn tất nhiệm vụ cố vấn" }),
        },
      ),
      { params: Promise.resolve({ competitionId: competition.id, invitationId }) },
    );
    expect(revokeRes.status).toBe(200);
    expect(await revokeRes.json()).toEqual({ invitationId, status: "REVOKED" });

    expect((await findAccessGrants(prisma, mentor.id)).mentorCompetitionIds).not.toContain(
      competition.id,
    );
    expect(
      (await prisma.mentorSlot.findUniqueOrThrow({ where: { id: unbookedSlot.id } })).isCancelled,
    ).toBe(true);
    expect(
      (await prisma.mentorSlot.findUniqueOrThrow({ where: { id: upcomingSlot.id } })).isCancelled,
    ).toBe(true);
    expect(
      (await prisma.mentorSlot.findUniqueOrThrow({ where: { id: doneSlot.id } })).isCancelled,
    ).toBe(false);
    expect(
      (await prisma.mentorBooking.findUniqueOrThrow({ where: { id: doneBooking.id } })).status,
    ).toBe("DONE");
    expect(
      await prisma.auditLog.count({ where: { targetId: invitationId, action: "MENTOR_REMOVED" } }),
    ).toBe(1);
  });
});
