import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";
import type { ActiveSession } from "@/lib/auth/session";
import { createJudgeInvitationsHandler } from "./create-judge";

const competitionId = "018f0000-0000-7000-8000-000000000010";
const unitId = "018f0000-0000-7000-8000-000000000011";
const userId = "018f0000-0000-7000-8000-000000000012";
const now = new Date("2026-12-17T12:00:00.000Z");

function setup({ membership = true } = {}) {
  const tx = {
    $queryRaw: vi
      .fn()
      .mockResolvedValueOnce([{ id: competitionId, organizer_unit_id: unitId }])
      .mockResolvedValueOnce([{ id: unitId, status: "APPROVED" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(membership ? [{ role: "COLLABORATOR" }] : [])
      // Không thuộc đơn vị cấp trên nào.
      .mockResolvedValue([{ found: false }]),
    invitation: {
      findFirst: vi.fn().mockResolvedValue(null),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn().mockResolvedValue({}),
    },
    outboxEvent: { create: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    consentRecord: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { purpose: "CORE_PROCESSING", policyVersion: CONSENT_POLICY_VERSION, withdrawnAt: null },
        ]),
    },
    $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  };
  const session = { user: { id: userId, systemRole: "STUDENT" } } as ActiveSession;
  const handler = createJudgeInvitationsHandler({
    prisma: () => prisma as unknown as PrismaClient,
    now: () => now,
    session: () => Promise.resolve(session),
  });
  return { handler, prisma, tx };
}

function input(emails = ["judge@example.test"]) {
  return {
    params: { competitionId },
    request: new Request("http://localhost", { method: "POST" }),
    query: undefined,
    body: { emails },
    headers: undefined,
    correlationId: "test",
  };
}

describe("API-96 judge invitations", () => {
  it("creates a scoped invitation and outbox event atomically without returning a token", async () => {
    const { handler, tx } = setup();
    const response = await handler(input());
    const body = (await response.json()) as { invitations: { kind: string; expiresAt: string }[] };
    expect(response.status).toBe(201);
    expect(body.invitations).toHaveLength(1);
    expect(body.invitations[0]).toMatchObject({ kind: "JUDGE", competitionId, status: "PENDING" });
    expect(body.invitations[0]?.expiresAt).toBe("2026-12-24T12:00:00.000Z");
    expect(JSON.stringify(body)).not.toMatch(/token|judge@example\.test/i);
    expect(tx.invitation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        kind: "JUDGE",
        competitionId,
        organizerUnitId: null,
      }) as unknown,
    });
    expect(tx.outboxEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: "SEND_JUDGE_INVITATION" }) as unknown,
    });
  });

  it("rejects a caller without a live BTC membership before creating invitations", async () => {
    const { handler, tx } = setup({ membership: false });
    await expect(handler(input())).rejects.toMatchObject({ errorCode: "NOT_FOUND" });
    expect(tx.invitation.create).not.toHaveBeenCalled();
  });

  it("returns conflict for a recent pending invitation", async () => {
    const { handler, tx } = setup();
    tx.invitation.findFirst.mockResolvedValue({
      id: "018f0000-0000-7000-8000-000000000020",
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: new Date(now.getTime() - 10_000),
    });
    await expect(handler(input())).rejects.toMatchObject({ errorCode: "CONFLICT" });
    expect(tx.invitation.create).not.toHaveBeenCalled();
  });
});
