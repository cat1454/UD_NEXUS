import {
  deriveOrganizerInvitationToken,
  hashInvitationToken,
  type InvitationTokenKeyring,
} from "@ud-nexus/core";
import type { OutboxEventModel, PrismaClient } from "@ud-nexus/db";
import type { Mailer, SendMailInput } from "@ud-nexus/mailer";
import { describe, expect, it, vi } from "vitest";
import { createOrganizerInvitationConsumer } from "./send-organizer-invitation";

const invitationId = "018f0000-0000-7000-8000-000000000001";
const now = new Date("2026-12-15T12:00:00.000Z");
const keyring: InvitationTokenKeyring = {
  activeVersion: "v1",
  keys: new Map([["v1", new Uint8Array(32).fill(7)]]),
};

function outboxEvent(payload: unknown = { invitationId, keyVersion: "v1" }) {
  return {
    id: "018f0000-0000-7000-8000-000000000002",
    aggregateType: "INVITATION",
    aggregateId: invitationId,
    eventType: "SEND_ORGANIZER_INVITATION",
    payload,
  } as OutboxEventModel;
}

describe("SEND_ORGANIZER_INVITATION consumer", () => {
  it("reconstructs the same token on retry without persisting it", async () => {
    const token = await deriveOrganizerInvitationToken({
      invitationId,
      keyVersion: "v1",
      key: keyring.keys.get("v1")!,
    });
    const invitation = {
      id: invitationId,
      kind: "ORGANIZER_MEMBER",
      organizerUnitId: "018f0000-0000-7000-8000-000000000003",
      competitionId: null,
      email: "member@example.test",
      memberRole: "COLLABORATOR",
      tokenHash: await hashInvitationToken(token),
      status: "PENDING",
      expiresAt: new Date(now.getTime() + 60_000),
      revokedAt: null,
      organizerUnit: { name: "Unit", status: "APPROVED" },
    };
    const findUnique = vi.fn().mockResolvedValue(invitation);
    const send = vi.fn((_input: SendMailInput): Promise<void> => Promise.resolve());
    const prisma = { invitation: { findUnique } } as unknown as PrismaClient;
    const mailer = { send, close: vi.fn() } satisfies Mailer;
    const consumer = createOrganizerInvitationConsumer({
      prisma,
      mailer,
      keyring,
      webOrigin: "https://nexus.example.test",
      now: () => now,
    });

    await consumer(outboxEvent());
    await consumer(outboxEvent());

    expect(send).toHaveBeenCalledTimes(2);
    const first = send.mock.calls[0]?.[0];
    const second = send.mock.calls[1]?.[0];
    expect(first?.text).toContain(token);
    expect(second?.text).toContain(token);
    expect(first?.text).toBe(second?.text);
    expect(JSON.stringify(outboxEvent())).not.toContain(token);
    expect(findUnique).toHaveBeenCalledTimes(2);

    for (const state of [
      { status: "ACCEPTED" },
      { status: "REVOKED", revokedAt: now },
      { organizerUnit: { name: "Unit", status: "REJECTED" } },
    ]) {
      findUnique.mockResolvedValueOnce({ ...invitation, ...state });
      await consumer(outboxEvent());
    }
    await expect(consumer(outboxEvent({ invitationId, keyVersion: "missing" }))).rejects.toThrow(
      "key version unavailable",
    );
    findUnique.mockResolvedValueOnce({ ...invitation, tokenHash: "0".repeat(64) });
    await expect(consumer(outboxEvent())).rejects.toThrow("integrity check failed");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("does not send an expired invitation and marks it expired", async () => {
    const invitation = {
      id: invitationId,
      kind: "ORGANIZER_MEMBER",
      organizerUnitId: "018f0000-0000-7000-8000-000000000003",
      competitionId: null,
      email: "member@example.test",
      memberRole: "COLLABORATOR",
      tokenHash: "0".repeat(64),
      status: "PENDING",
      expiresAt: new Date(now.getTime() - 1),
      revokedAt: null,
      organizerUnit: { name: "Unit", status: "APPROVED" },
    };
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const send = vi.fn((_input: SendMailInput): Promise<void> => Promise.resolve());
    const prisma = {
      invitation: { findUnique: vi.fn().mockResolvedValue(invitation), updateMany },
    } as unknown as PrismaClient;
    const mailer = { send, close: vi.fn() } satisfies Mailer;
    const consumer = createOrganizerInvitationConsumer({
      prisma,
      mailer,
      keyring,
      webOrigin: "https://nexus.example.test",
      now: () => now,
    });

    await consumer(outboxEvent());

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "EXPIRED" } }),
    );
    expect(send).not.toHaveBeenCalled();
  });
});
