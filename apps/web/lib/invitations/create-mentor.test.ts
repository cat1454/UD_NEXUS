import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";
import { createMentorInvitationsHandler, type CreateMentorInvitationsDeps } from "./create-mentor";
import { createMentorInvitationsEndpoint } from "./create-mentor-contract";

const compId = "018f0000-0000-7000-8000-000000000001";
const unitId = "018f0000-0000-7000-8000-000000000002";
const actorId = "018f0000-0000-7000-8000-000000000003";
const now = new Date("2026-12-22T09:00:00Z");

describe("API-95 create mentor invitations", () => {
  it("validates lowercase unique email array", () => {
    const body = createMentorInvitationsEndpoint.body;
    if (!body) throw new Error("Expected body schema");
    expect(body.safeParse({ emails: ["mentor@example.test"] }).success).toBe(true);
    expect(body.safeParse({ emails: ["Mentor@example.test"] }).success).toBe(false);
    expect(body.safeParse({ emails: ["mentor@example.test", "mentor@example.test"] }).success).toBe(
      false,
    );
  });

  it("creates a PENDING MENTOR invitation with 7-day expiry and outbox event", async () => {
    const createInvitation = vi.fn().mockResolvedValue({});
    const createOutbox = vi.fn().mockResolvedValue({});
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: compId, organizer_unit_id: unitId }])
        .mockResolvedValueOnce([{ id: unitId, status: "APPROVED" }])
        .mockResolvedValueOnce([{ user_id: actorId }]),
      organizerMember: {
        findUnique: vi.fn().mockResolvedValue({ role: "LEAD", revokedAt: null }),
      },
      invitation: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: createInvitation,
      },
      outboxEvent: { create: createOutbox },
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
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaClient;

    const deps: CreateMentorInvitationsDeps = {
      prisma: () => prisma,
      now: () => now,
      session: vi.fn().mockResolvedValue({
        user: { id: actorId, systemRole: "STAFF" },
      }),
    };

    const response = await createMentorInvitationsHandler(deps)({
      request: new Request("https://nexus.test/api/v1/organizer/competitions/x/mentor-invitations"),
      params: { competitionId: compId },
      query: undefined,
      headers: undefined,
      body: { emails: ["mentor@example.test"] },
      correlationId: "018f0000-0000-7000-8000-000000000099",
    });

    expect(response.status).toBe(201);
    const json = (await response.json()) as {
      invitations: { kind: string; status: string; expiresAt: string }[];
    };
    expect(json.invitations).toHaveLength(1);
    expect(json.invitations[0]).toMatchObject({
      kind: "MENTOR",
      status: "PENDING",
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });
    expect(createInvitation).toHaveBeenCalledOnce();
    expect(createOutbox).toHaveBeenCalledWith({
      data: expect.objectContaining({ eventType: "SEND_MENTOR_INVITATION" }) as unknown,
    });
  });

  it("rejects duplicate PENDING invite within 60 seconds with 409 CONFLICT", async () => {
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: compId, organizer_unit_id: unitId }])
        .mockResolvedValueOnce([{ id: unitId, status: "APPROVED" }])
        .mockResolvedValueOnce([{ user_id: actorId }]),
      organizerMember: {
        findUnique: vi.fn().mockResolvedValue({ role: "COLLABORATOR", revokedAt: null }),
      },
      invitation: {
        findFirst: vi.fn().mockResolvedValue({
          id: "018f0000-0000-7000-8000-000000000010",
          expiresAt: new Date(now.getTime() + 60_000),
          createdAt: new Date(now.getTime() - 10_000),
        }),
      },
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
      $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaClient;

    const deps: CreateMentorInvitationsDeps = {
      prisma: () => prisma,
      now: () => now,
      session: vi.fn().mockResolvedValue({
        user: { id: actorId, systemRole: "STAFF" },
      }),
    };

    await expect(
      createMentorInvitationsHandler(deps)({
        request: new Request(
          "https://nexus.test/api/v1/organizer/competitions/x/mentor-invitations",
        ),
        params: { competitionId: compId },
        query: undefined,
        headers: undefined,
        body: { emails: ["mentor@example.test"] },
        correlationId: "018f0000-0000-7000-8000-000000000099",
      }),
    ).rejects.toMatchObject({ errorCode: "CONFLICT" });
  });
});
