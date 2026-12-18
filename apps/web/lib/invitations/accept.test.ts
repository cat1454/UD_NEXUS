import { createHash } from "node:crypto";
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";
import type { ActiveSession } from "@/lib/auth/session";
import { createAcceptOrganizerInvitationHandler } from "./accept";

const token = `test_${"x".repeat(43)}`;
const userId = "018f0000-0000-7000-8000-000000000001";
const unitId = "018f0000-0000-7000-8000-000000000010";
const invitationId = "018f0000-0000-7000-8000-000000000020";
const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
const invitation = {
  id: invitationId,
  tokenHash,
  kind: "ORGANIZER_MEMBER",
  organizerUnitId: unitId,
  competitionId: null,
  email: "member@example.test",
  memberRole: "COLLABORATOR",
  status: "PENDING",
  expiresAt: new Date("2026-12-20T00:00:00.000Z"),
  invitedById: "018f0000-0000-7000-8000-000000000002",
  acceptedById: null,
  acceptedAt: null,
  revokedAt: null,
};

function setup(
  email = "member@example.test",
  current: unknown = invitation,
  clock = () => new Date("2026-12-15T00:00:00.000Z"),
  lookup: unknown = {
    id: invitationId,
    organizerUnitId: unitId,
    competitionId: null,
    kind: "ORGANIZER_MEMBER",
  },
) {
  const tx = {
    user: { findUnique: vi.fn().mockResolvedValue({ email, schoolEmail: null }) },
    $queryRaw: vi.fn().mockResolvedValue([{ id: unitId }]),
    invitation: {
      findUnique: vi.fn().mockResolvedValue(current),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    organizerUnit: { findUnique: vi.fn().mockResolvedValue({ status: "APPROVED" }) },
    organizerMember: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    consentRecord: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { purpose: "CORE_PROCESSING", policyVersion: CONSENT_POLICY_VERSION, withdrawnAt: null },
        ]),
    },
    invitation: {
      findUnique: vi.fn().mockResolvedValue(lookup),
    },
    $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  const session = {
    user: { id: userId, email },
  } as ActiveSession;
  const handler = createAcceptOrganizerInvitationHandler({
    prisma: () => prisma as unknown as PrismaClient,
    now: clock,
    session: () => Promise.resolve(session),
  });
  return { handler, prisma, tx };
}

describe("API-81 organizer invitation acceptance", () => {
  it("rejects a token that expires while the request waits for database locks", async () => {
    const clock = vi
      .fn()
      .mockReturnValueOnce(new Date("2026-12-19T23:59:59.000Z"))
      .mockReturnValue(new Date("2026-12-20T00:00:01.000Z"));
    const { handler, tx } = setup("member@example.test", invitation, clock);
    await expect(
      handler({
        params: { token },
        request: new Request("http://localhost", { method: "POST" }),
        query: undefined,
        body: undefined,
        headers: undefined,
        correlationId: "test-correlation",
      }),
    ).rejects.toMatchObject({ errorCode: "INVITATION_INVALID" });
    expect(tx.invitation.updateMany).not.toHaveBeenCalled();
    expect(tx.organizerMember.create).not.toHaveBeenCalled();
  });
  it("claims a valid token and creates the scoped membership atomically", async () => {
    const { handler, tx } = setup();
    const response = await handler({
      params: { token },
      request: new Request("http://localhost", { method: "POST" }),
      query: undefined,
      body: undefined,
      headers: undefined,
      correlationId: "test-correlation",
    });
    expect(response.status).toBe(200);
    expect(tx.invitation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "PENDING" }) as unknown,
        data: expect.objectContaining({ status: "ACCEPTED", acceptedById: userId }) as unknown,
      }),
    );
    expect(tx.organizerMember.create).toHaveBeenCalledWith({
      data: {
        organizerUnitId: unitId,
        userId,
        addedById: invitation.invitedById,
        role: "COLLABORATOR",
      },
    });
  });

  it("accepts the verified school email", async () => {
    const { handler, tx } = setup("personal@example.test");
    tx.user.findUnique.mockResolvedValue({
      email: "personal@example.test",
      schoolEmail: "member@example.test",
    });
    const response = await handler({
      params: { token },
      request: new Request("http://localhost", { method: "POST" }),
      query: undefined,
      body: undefined,
      headers: undefined,
      correlationId: "test",
    });
    expect(response.status).toBe(200);
  });
  it("rejects a different recipient without claiming the invitation", async () => {
    const { handler, tx } = setup("other@example.test");
    await expect(
      handler({
        params: { token },
        request: new Request("http://localhost", { method: "POST" }),
        query: undefined,
        body: undefined,
        headers: undefined,
        correlationId: "test-correlation",
      }),
    ).rejects.toMatchObject({ errorCode: "INVITATION_INVALID" });
    expect(tx.invitation.updateMany).not.toHaveBeenCalled();
    expect(tx.organizerMember.create).not.toHaveBeenCalled();
  });

  it("accepts a JUDGE invitation without creating an organizer membership", async () => {
    const competitionId = "018f0000-0000-7000-8000-000000000030";
    const judgeInvitation = {
      ...invitation,
      kind: "JUDGE",
      organizerUnitId: null,
      competitionId,
      memberRole: null,
    };
    const { handler, tx } = setup("member@example.test", judgeInvitation, undefined, {
      id: invitationId,
      organizerUnitId: null,
      competitionId,
      kind: "JUDGE",
    });
    const response = await handler({
      params: { token },
      request: new Request("http://localhost", { method: "POST" }),
      query: undefined,
      body: undefined,
      headers: undefined,
      correlationId: "test-correlation",
    });
    expect(response.status).toBe(200);
    expect(tx.invitation.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "ACCEPTED", acceptedById: userId }) as unknown,
      }),
    );
    expect(tx.organizerMember.create).not.toHaveBeenCalled();
  });
});
