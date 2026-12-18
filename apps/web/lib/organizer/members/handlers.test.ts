import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";
import type { ActiveSession } from "@/lib/auth/session";
import { createUpdateOrganizerMemberHandler } from "./handlers";

describe("API-80 actor scope", () => {
  it.each([
    { member: null, code: "NOT_FOUND" },
    { member: { role: "LEAD", revokedAt: new Date() }, code: "NOT_FOUND" },
    { member: { role: "COLLABORATOR", revokedAt: null }, code: "FORBIDDEN" },
  ])("rejects $code before any member mutation", async ({ member, code }) => {
    const unitId = "018f0000-0000-7000-8000-000000000010";
    const userId = "018f0000-0000-7000-8000-000000000001";
    const update = vi.fn();
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: unitId }]),
      organizerMember: { findUnique: vi.fn().mockResolvedValue(member), update },
    };
    const prisma = {
      consentRecord: {
        findMany: vi.fn().mockResolvedValue([
          {
            purpose: "CORE_PROCESSING",
            policyVersion: CONSENT_POLICY_VERSION,
            withdrawnAt: null,
          },
        ]),
      },
      $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    };
    const handler = createUpdateOrganizerMemberHandler({
      prisma: () => prisma as unknown as PrismaClient,
      now: () => new Date("2026-12-16T00:00:00.000Z"),
      session: () => Promise.resolve({ user: { id: userId } } as ActiveSession),
    });
    await expect(
      handler({
        request: new Request("http://localhost", { method: "PATCH" }),
        params: { unitId, userId },
        body: { role: "COLLABORATOR" },
        query: undefined,
        headers: undefined,
        correlationId: "018f0000-0000-7000-8000-000000000020",
      }),
    ).rejects.toMatchObject({ errorCode: code });
    expect(update).not.toHaveBeenCalled();
  });
});
