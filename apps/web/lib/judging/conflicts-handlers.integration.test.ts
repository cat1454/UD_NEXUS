import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, createSession } from "@/lib/auth/session";
import { requirePrincipal } from "@/lib/auth/guard";

import { createGetJudgeConflictsHandler } from "./conflicts-handlers";
import { getJudgeConflictsEndpoint } from "./conflicts-endpoints";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-17T00:00:00.000Z");

let db: TestDatabase;
let prisma: PrismaClient;
let competitionId: string;
let judgeCookie: string;
let otherUserCookie: string;
let ownReason: string;
let otherReason: string;

interface Api109Body {
  readonly conflicts: readonly {
    readonly teamId: string;
    readonly faculty: string | null;
    readonly kind: string;
    readonly reason: string;
  }[];
  readonly teams: readonly { readonly teamId: string; readonly name: string }[];
}

function isApi109Body(value: unknown): value is Api109Body {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return (
    Array.isArray(body.conflicts) &&
    body.conflicts.every(
      (conflict: unknown) =>
        typeof conflict === "object" &&
        conflict !== null &&
        typeof (conflict as Record<string, unknown>).teamId === "string" &&
        ((conflict as Record<string, unknown>).faculty === null ||
          typeof (conflict as Record<string, unknown>).faculty === "string") &&
        typeof (conflict as Record<string, unknown>).kind === "string" &&
        typeof (conflict as Record<string, unknown>).reason === "string",
    ) &&
    Array.isArray(body.teams) &&
    body.teams.every(
      (team: unknown) =>
        typeof team === "object" &&
        team !== null &&
        typeof (team as Record<string, unknown>).teamId === "string" &&
        typeof (team as Record<string, unknown>).name === "string",
    )
  );
}

beforeAll(async () => {
  db = await createTestDatabase("it_t061_api109");
  prisma = db.prisma;
  const factories = createTestFactories(prisma, { namespace: "t061a" });

  const inviter = await factories.user();
  const judge = await factories.user();
  const otherUser = await factories.user();
  const competition = await factories.competition({ createdById: inviter.id });
  competitionId = competition.id;

  await prisma.invitation.create({
    data: {
      kind: "JUDGE",
      competitionId,
      email: judge.email,
      tokenHash: "a".repeat(64),
      status: "ACCEPTED",
      expiresAt: new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000),
      invitedById: inviter.id,
      acceptedById: judge.id,
      acceptedAt: NOW,
    },
  });

  const team = await prisma.team.create({
    data: { competitionId, name: "Integration team", source: "DIRECT" },
  });
  ownReason = "judge's own conflict";
  otherReason = "another judge's private conflict";
  await prisma.judgeConflict.createMany({
    data: [
      {
        competitionId,
        judgeId: judge.id,
        teamId: team.id,
        kind: "SUPERVISOR",
        reason: ownReason,
        declaredAt: NOW,
      },
      {
        competitionId,
        judgeId: otherUser.id,
        teamId: team.id,
        kind: "SUPERVISOR",
        reason: otherReason,
        declaredAt: NOW,
      },
    ],
  });

  const [judgeSession, otherSession] = await Promise.all([
    createSession(prisma, {
      userId: judge.id,
      systemRole: judge.systemRole,
      userAgent: "vitest",
      now: NOW,
    }),
    createSession(prisma, {
      userId: otherUser.id,
      systemRole: otherUser.systemRole,
      userAgent: "vitest",
      now: NOW,
    }),
  ]);
  judgeCookie = `${SESSION_COOKIE}=${judgeSession.token}`;
  otherUserCookie = `${SESSION_COOKIE}=${otherSession.token}`;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

function createGetHandler() {
  const get = apiRoute(
    getJudgeConflictsEndpoint,
    createGetJudgeConflictsHandler({
      prisma: () => prisma,
      now: () => NOW,
      principal: async (client, request, now) =>
        (await requirePrincipal(client, request, now)).principal,
    }),
  );
  return (cookie: string) =>
    get(
      new Request(`${ORIGIN}/api/v1/judge/competitions/${competitionId}/conflicts`, {
        headers: { cookie },
      }),
      { params: Promise.resolve({ competitionId }) },
    );
}

describe("API-109 GET PostgreSQL integration", () => {
  it("returns only the authenticated judge's conflicts and hides them from another user", async () => {
    const get = createGetHandler();

    const judgeResponse = await get(judgeCookie);
    expect(judgeResponse.status).toBe(200);
    const body: unknown = await judgeResponse.json();
    expect(isApi109Body(body)).toBe(true);
    if (!isApi109Body(body)) throw new Error("Unexpected API-109 response body");
    expect(body).toEqual({
      conflicts: [
        {
          teamId: body.conflicts[0]?.teamId,
          faculty: null,
          kind: "SUPERVISOR",
          reason: ownReason,
        },
      ],
      teams: [{ teamId: body.conflicts[0]?.teamId, name: "Integration team" }],
    });
    expect(JSON.stringify(body) ?? "").not.toContain(otherReason);
    expect(judgeResponse.headers.get("cache-control")).toBe("private, no-store");

    const otherResponse = await get(otherUserCookie);
    expect(otherResponse.status).toBe(404);
    expect(JSON.stringify(await otherResponse.json()) ?? "").not.toContain(ownReason);
  });
});
