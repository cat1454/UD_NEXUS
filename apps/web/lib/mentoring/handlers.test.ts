import { NO_SCOPED_GRANTS, type Principal } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

const appendAuditLogMock = vi.fn().mockResolvedValue(undefined);
vi.mock("@ud-nexus/db", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    appendAuditLog: (...args: unknown[]): Promise<unknown> =>
      appendAuditLogMock(...args) as Promise<unknown>,
  };
});
import {
  createRevokeJudgeInvitationHandler,
  type RevokeJudgeInvitationDeps,
} from "@/lib/judging/revoke-handler";
import { configureRoundMentoringEndpoint } from "./endpoints";
import {
  createConfigureRoundMentoringHandler,
  createListCompetitionMentorsHandler,
  type MentoringHandlersDeps,
} from "./handlers";

const compId = "018f0000-0000-7000-8000-000000000001";
const unitId = "018f0000-0000-7000-8000-000000000002";
const roundId = "018f0000-0000-7000-8000-000000000003";
const actorId = "018f0000-0000-7000-8000-000000000004";
const mentorId = "018f0000-0000-7000-8000-000000000005";
const invId = "018f0000-0000-7000-8000-000000000006";
const now = new Date("2026-12-22T09:00:00Z");

const btcPrincipal: Principal = {
  userId: actorId,
  systemRole: "STAFF",
  grants: {
    ...NO_SCOPED_GRANTS,
    organizerUnits: [{ organizerUnitId: unitId, role: "LEAD" }],
  },
};

describe("API-94 configure round mentoring", () => {
  it("validates enabled and maxSessionsPerTeam pairing", () => {
    const body = configureRoundMentoringEndpoint.body;
    if (!body) throw new Error("Expected body schema");
    expect(body.safeParse({ enabled: true, maxSessionsPerTeam: 2 }).success).toBe(true);
    expect(body.safeParse({ enabled: true, maxSessionsPerTeam: null }).success).toBe(false);
    expect(body.safeParse({ enabled: true, maxSessionsPerTeam: 0 }).success).toBe(false);
    expect(body.safeParse({ enabled: false, maxSessionsPerTeam: null }).success).toBe(true);
    expect(body.safeParse({ enabled: false }).success).toBe(true);
    expect(body.safeParse({ enabled: false, maxSessionsPerTeam: 2 }).success).toBe(false);
  });

  it("updates round mentoring config and writes audit log", async () => {
    const updateRound = vi.fn().mockResolvedValue({
      id: roundId,
      mentoringEnabled: true,
      mentorSessionsPerTeam: 3,
    });
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      round: {
        findUnique: vi.fn().mockResolvedValue({ competitionId: compId }),
        findUniqueOrThrow: vi
          .fn()
          .mockResolvedValue({ mentoringEnabled: false, mentorSessionsPerTeam: null }),
        update: updateRound,
      },
      organizerMember: {
        findUnique: vi.fn().mockResolvedValue({ role: "LEAD", revokedAt: null }),
      },
      auditLog: { create: auditCreate },
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: compId, organizer_unit_id: unitId }])
        .mockResolvedValueOnce([{ id: unitId }])
        .mockResolvedValueOnce([{ user_id: actorId }])
        .mockResolvedValueOnce([{ id: roundId }]),
    };
    const prisma = {
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaClient;

    const deps: MentoringHandlersDeps = {
      prisma: () => prisma,
      now: () => now,
      principal: vi.fn().mockResolvedValue(btcPrincipal),
    };

    const res = await createConfigureRoundMentoringHandler(deps)({
      request: new Request("https://nexus.test/api/v1/organizer/rounds/x/mentoring"),
      params: { roundId },
      query: undefined,
      headers: undefined,
      body: { enabled: true, maxSessionsPerTeam: 3 },
      correlationId: "018f0000-0000-7000-8000-000000000099",
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      roundId,
      mentoringEnabled: true,
      maxSessionsPerTeam: 3,
    });
    expect(updateRound).toHaveBeenCalledWith({
      where: { id: roundId },
      data: { mentoringEnabled: true, mentorSessionsPerTeam: 3 },
      select: { id: true, mentoringEnabled: true, mentorSessionsPerTeam: true },
    });
    expect(auditCreate).toHaveBeenCalledTimes(0);
    expect(appendAuditLogMock).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ action: "ROUND_MENTORING_UPDATED", targetId: roundId }) as unknown,
    );
    appendAuditLogMock.mockClear();
  });
});

describe("API-169 list competition mentors", () => {
  it("returns mentor invitations with upcoming booking counts", async () => {
    const findManyBookings = vi
      .fn()
      .mockResolvedValue([{ slot: { mentorId } }, { slot: { mentorId } }]);
    const prisma = {
      competition: {
        findUnique: vi.fn().mockResolvedValue({ id: compId, organizerUnitId: unitId }),
      },
      invitation: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: invId,
            status: "ACCEPTED",
            expiresAt: new Date(now.getTime() + 60_000),
            acceptedById: mentorId,
            acceptedBy: { fullName: "Cố vấn A" },
          },
          {
            id: "018f0000-0000-7000-8000-000000000007",
            status: "PENDING",
            expiresAt: new Date(now.getTime() - 1000),
            acceptedById: null,
            acceptedBy: null,
          },
        ]),
      },
      mentorBooking: {
        findMany: findManyBookings,
      },
    } as unknown as PrismaClient;

    const deps: MentoringHandlersDeps = {
      prisma: () => prisma,
      now: () => now,
      principal: vi.fn().mockResolvedValue(btcPrincipal),
    };

    const res = await createListCompetitionMentorsHandler(deps)({
      request: new Request("https://nexus.test/api/v1/organizer/competitions/x/mentors"),
      params: { competitionId: compId },
      query: undefined,
      headers: undefined,
      body: undefined,
      correlationId: "018f0000-0000-7000-8000-000000000099",
    });

    expect(res.status).toBe(200);
    expect(findManyBookings).toHaveBeenCalledWith({
      where: {
        status: "BOOKED",
        slot: {
          competitionId: compId,
          mentorId: { in: [mentorId] },
          startsAt: { gt: now },
        },
      },
      select: { slot: { select: { mentorId: true } } },
    });
    expect(await res.json()).toEqual([
      {
        invitationId: invId,
        mentorId,
        name: "Cố vấn A",
        invitationStatus: "ACCEPTED",
        upcomingBookingCount: 2,
      },
      {
        invitationId: "018f0000-0000-7000-8000-000000000007",
        mentorId: null,
        name: null,
        invitationStatus: "EXPIRED",
        upcomingBookingCount: 0,
      },
    ]);
  });
});

describe("API-168 revoke mentor invitation (D21)", () => {
  it("blocks revoking accepted MENTOR with upcoming BOOKED sessions", async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: compId, organizer_unit_id: unitId }])
        .mockResolvedValueOnce([{ id: unitId }])
        .mockResolvedValueOnce([{ user_id: actorId }])
        .mockResolvedValueOnce([{ id: invId }]),
      organizerMember: {
        findUnique: vi.fn().mockResolvedValue({ role: "LEAD", revokedAt: null }),
      },
      invitation: {
        findFirst: vi.fn().mockResolvedValue({
          id: invId,
          kind: "MENTOR",
          status: "ACCEPTED",
          acceptedById: mentorId,
          expiresAt: new Date(now.getTime() + 60_000),
        }),
      },
      mentorBooking: {
        count: vi.fn().mockResolvedValue(1),
      },
    };
    const prisma = {
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaClient;

    const deps: RevokeJudgeInvitationDeps = {
      prisma: () => prisma,
      now: () => now,
      session: vi.fn().mockResolvedValue({ user: { id: actorId, systemRole: "STAFF" } }),
    };

    await expect(
      createRevokeJudgeInvitationHandler(deps)({
        request: new Request(
          "https://nexus.test/api/v1/organizer/competitions/x/invitations/y/revoke",
        ),
        params: { competitionId: compId, invitationId: invId },
        query: undefined,
        headers: undefined,
        body: { reason: "Rút khỏi hội đồng cố vấn" },
        correlationId: "018f0000-0000-7000-8000-000000000099",
      }),
    ).rejects.toMatchObject({ errorCode: "CONFLICT" });
  });

  it("cancels unbooked slots, writes MENTOR_REMOVED audit and revokes accepted MENTOR", async () => {
    const slotUpdateMany = vi.fn().mockResolvedValue({ count: 2 });
    const invitationUpdate = vi.fn().mockResolvedValue({});
    const auditCreate = vi.fn().mockResolvedValue({});
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: compId, organizer_unit_id: unitId }])
        .mockResolvedValueOnce([{ id: unitId }])
        .mockResolvedValueOnce([{ user_id: actorId }])
        .mockResolvedValueOnce([{ id: invId }]),
      organizerMember: {
        findUnique: vi.fn().mockResolvedValue({ role: "LEAD", revokedAt: null }),
      },
      invitation: {
        findFirst: vi.fn().mockResolvedValue({
          id: invId,
          kind: "MENTOR",
          status: "ACCEPTED",
          acceptedById: mentorId,
          expiresAt: new Date(now.getTime() + 60_000),
        }),
        update: invitationUpdate,
      },
      mentorBooking: { count: vi.fn().mockResolvedValue(0) },
      mentorSlot: { updateMany: slotUpdateMany },
      auditLog: { create: auditCreate },
    };
    const prisma = {
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaClient;

    const deps: RevokeJudgeInvitationDeps = {
      prisma: () => prisma,
      now: () => now,
      session: vi.fn().mockResolvedValue({ user: { id: actorId, systemRole: "STAFF" } }),
    };

    const res = await createRevokeJudgeInvitationHandler(deps)({
      request: new Request(
        "https://nexus.test/api/v1/organizer/competitions/x/invitations/y/revoke",
      ),
      params: { competitionId: compId, invitationId: invId },
      query: undefined,
      headers: undefined,
      body: { reason: "Hoàn tất nhiệm vụ cố vấn" },
      correlationId: "018f0000-0000-7000-8000-000000000099",
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ invitationId: invId, status: "REVOKED" });
    expect(slotUpdateMany).toHaveBeenCalledWith({
      where: {
        competitionId: compId,
        mentorId,
        isCancelled: false,
        bookings: { none: { status: { in: ["BOOKED", "DONE"] } } },
      },
      data: { isCancelled: true },
    });
    expect(auditCreate).toHaveBeenCalledTimes(0);
    expect(appendAuditLogMock).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: "MENTOR_REMOVED",
        targetId: invId,
        reason: "Hoàn tất nhiệm vụ cố vấn",
      }) as unknown,
    );
    expect(invitationUpdate).toHaveBeenCalledWith({
      where: { id: invId },
      data: { status: "REVOKED", revokedAt: now, revokedById: actorId },
    });
  });
});
