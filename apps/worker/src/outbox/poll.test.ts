import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";
import { outboxPoll } from "./poll";

describe("outboxPoll delivery privacy", () => {
  it("stores a generic retry code and does not log SMTP error text", async () => {
    const secret = "https://nexus.example.test/invitations/accept?token=raw-secret";
    const event = {
      id: "018f0000-0000-7000-8000-000000000002",
      eventType: "SEND_ORGANIZER_INVITATION",
      aggregateType: "INVITATION",
      aggregateId: "018f0000-0000-7000-8000-000000000001",
      payload: { invitationId: "018f0000-0000-7000-8000-000000000001", keyVersion: "v1" },
      attempts: 1,
    };
    const updates: unknown[] = [];
    const updateMany = vi.fn((update: unknown): Promise<{ count: number }> => {
      updates.push(update);
      return Promise.resolve({ count: 1 });
    });
    const db = {
      $transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) => callback(db)),
      outboxEvent: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce({ id: event.id, eventType: event.eventType, attempts: 0 })
          .mockResolvedValue(null),
        updateManyAndReturn: vi.fn().mockResolvedValue([{ ...event, status: "PROCESSING" }]),
        updateMany,
      },
    } as unknown as PrismaClient;
    const logger = { info: vi.fn(), error: vi.fn() };
    const poll = outboxPoll(
      db,
      new Map([["SEND_ORGANIZER_INVITATION", async () => Promise.reject(new Error(secret))]]),
      { logger, clock: () => new Date("2026-12-16T00:00:00.000Z"), renewEveryMs: 60_000 },
    );

    await poll.run();

    expect(JSON.stringify(updates)).toContain('"status":"PENDING"');
    expect(JSON.stringify(updates)).toContain('"lastError":"DELIVERY_FAILED"');
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain(secret);
  });
});
