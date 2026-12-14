import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, hashToken } from "@/lib/auth/session";
import { PUBLIC_COMPETITION_STATUSES } from "@/lib/competitions/endpoints";

import type { DropSessionListDeps } from "./deps";
import { listDropSessionsEndpoint } from "./endpoints";
import { createListDropSessionsHandler } from "./handlers";

const NOW = new Date("2026-12-10T01:00:00.000Z");
const ORIGIN = "http://localhost:3000";
const USER_ID = "0193b000-0000-7000-8000-000000000010";
const COMP_ID = "0193b000-0000-7000-8000-000000000201";
const SESSION_ID_1 = "0193b000-0000-7000-8000-000000000401";
const SESSION_ID_2 = "0193b000-0000-7000-8000-000000000402";
const REG_ID_1 = "0193b000-0000-7000-8000-000000000501";
const SESSION_TOKEN = "test-student-session-token-0123456789abcdef";

function makeFakeSession(accountStatus: "ACTIVE" | "SUSPENDED" = "ACTIVE") {
  return {
    id: "0193b000-0000-7000-8000-000000000901",
    userId: USER_ID,
    tokenHash: hashToken(SESSION_TOKEN),
    csrfSecretHash: hashToken("csrf"),
    idleTimeoutMinutes: 30,
    lastSeenAt: NOW,
    expiresAt: new Date(NOW.getTime() + 30 * 60_000),
    absoluteExpiresAt: new Date(NOW.getTime() + 12 * 60 * 60_000),
    revokedAt: null,
    revokedReason: null,
    ipAddress: null,
    userAgent: null,
    createdAt: NOW,
    user: {
      id: USER_ID,
      email: "sv@dut.udn.vn",
      schoolEmail: "sv@dut.udn.vn",
      fullName: "Sinh viên thử nghiệm",
      authProvider: "GOOGLE",
      providerSubject: "sub-sv",
      systemRole: "STUDENT",
      universityId: null,
      studentCode: null,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedById: null,
      verifiedAt: NOW,
      accountStatus,
      anonRestrictedUntil: null,
      isReadyForTeam: false,
      thinkingAxesPublic: false,
      anonymizedAt: null,
      bio: null,
      createdAt: NOW,
      updatedAt: NOW,
    },
  };
}

function makeFakeDeps(options?: {
  session?: ReturnType<typeof makeFakeSession> | null;
  sessions?: {
    id: string;
    competitionId: string;
    startsAt: Date;
    batch: number;
    status: string;
    promptSnapshot?: string;
  }[];
  registrations?: {
    id: string;
    sessionId: string;
    kind: string;
    teamId: string | null;
    primaryAxis: string;
    secondaryAxis: string | null;
    filterStatus: string;
    confirmedAt: Date | null;
  }[];
}) {
  const activeSession = options?.session ?? null;
  const authFindUnique = vi.fn().mockResolvedValue(activeSession);
  const authUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const dropFindMany = vi.fn().mockResolvedValue(options?.sessions ?? []);
  const regFindMany = vi.fn().mockResolvedValue(options?.registrations ?? []);

  const prisma = {
    authSession: { findUnique: authFindUnique, updateMany: authUpdateMany },
    dropSession: { findMany: dropFindMany },
    dropRegistration: { findMany: regFindMany },
  } as unknown as PrismaClient;

  const deps: DropSessionListDeps = {
    prisma: () => prisma,
    now: () => NOW,
  };

  return { deps, dropFindMany, regFindMany };
}

describe("API-45 GET /api/v1/drop-sessions", () => {
  it("đăng ký endpoint trong OpenAPI 3.1", () => {
    const doc = buildOpenApiDocument(apiEndpoints);
    const paths = doc.paths as Record<string, Record<string, { operationId?: string }>>;
    expect(paths["/api/v1/drop-sessions"]?.get?.operationId).toBe("API-45");
  });

  it("trả 400 VALIDATION_ERROR khi competitionId hoặc khoảng thời gian from/to không hợp lệ", async () => {
    const { deps, dropFindMany } = makeFakeDeps();
    const handler = apiRoute(listDropSessionsEndpoint, createListDropSessionsHandler(deps));

    const badComp = await handler(new Request(`${ORIGIN}/api/v1/drop-sessions?competitionId=bad`));
    expect(badComp.status).toBe(400);
    expect(((await badComp.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");

    const badDate = await handler(new Request(`${ORIGIN}/api/v1/drop-sessions?from=2026-12-10`));
    expect(badDate.status).toBe(400);

    const invertedRange = await handler(
      new Request(
        `${ORIGIN}/api/v1/drop-sessions?from=2026-12-20T00:00:00.000Z&to=2026-12-10T00:00:00.000Z`,
      ),
    );
    expect(invertedRange.status).toBe(400);
    expect(dropFindMany).not.toHaveBeenCalled();
  });

  it("với Guest: chỉ lọc phiên chính thức của cuộc thi PUBLISHED trở lên và không trả prompt hay myRegistration", async () => {
    const { deps, dropFindMany, regFindMany } = makeFakeDeps({
      sessions: [
        {
          id: SESSION_ID_1,
          competitionId: COMP_ID,
          startsAt: new Date("2026-12-12T13:00:00.000Z"),
          batch: 0,
          status: "SCHEDULED",
          promptSnapshot: "Đề bài bí mật",
        },
      ],
    });
    const handler = apiRoute(listDropSessionsEndpoint, createListDropSessionsHandler(deps));

    const response = await handler(
      new Request(
        `${ORIGIN}/api/v1/drop-sessions?competitionId=${COMP_ID}&from=2026-12-11T00:00:00.000Z&to=2026-12-15T00:00:00.000Z`,
      ),
    );
    expect(response.status).toBe(200);
    const items = (await response.json()) as Record<string, unknown>[];
    expect(items).toEqual([
      {
        sessionId: SESSION_ID_1,
        competitionId: COMP_ID,
        startsAt: "2026-12-12T13:00:00.000Z",
        batch: 0,
        status: "SCHEDULED",
      },
    ]);
    expect("prompt" in (items[0] ?? {})).toBe(false);
    expect("myRegistration" in (items[0] ?? {})).toBe(false);

    const queryArg = dropFindMany.mock.calls[0]?.[0] as {
      where: { isTrial: boolean; competition: { status: { in: string[] } } };
    };
    expect(queryArg.where.isTrial).toBe(false);
    expect(queryArg.where.competition.status).toEqual({ in: [...PUBLIC_COMPETITION_STATUSES] });
    expect(regFindMany).not.toHaveBeenCalled();
  });

  it("với người dùng đã đăng nhập: trả thêm prompt và myRegistration trong 1 lần batch query", async () => {
    const { deps, regFindMany } = makeFakeDeps({
      session: makeFakeSession("ACTIVE"),
      sessions: [
        {
          id: SESSION_ID_1,
          competitionId: COMP_ID,
          startsAt: new Date("2026-12-12T13:00:00.000Z"),
          batch: 0,
          status: "COLLECTING",
          promptSnapshot: "Đề bài phiên 1",
        },
        {
          id: SESSION_ID_2,
          competitionId: COMP_ID,
          startsAt: new Date("2026-12-13T13:00:00.000Z"),
          batch: 0,
          status: "SCHEDULED",
          promptSnapshot: "Đề bài phiên 2",
        },
      ],
      registrations: [
        {
          id: REG_ID_1,
          sessionId: SESSION_ID_1,
          kind: "INDIVIDUAL",
          teamId: null,
          primaryAxis: "TECH_DATA",
          secondaryAxis: "BUSINESS_MODEL",
          filterStatus: "ACCEPTED",
          confirmedAt: new Date("2026-12-10T00:30:00.000Z"),
        },
      ],
    });
    const handler = apiRoute(listDropSessionsEndpoint, createListDropSessionsHandler(deps));

    const response = await handler(
      new Request(`${ORIGIN}/api/v1/drop-sessions`, {
        headers: { cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}` },
      }),
    );
    expect(response.status).toBe(200);
    const items = (await response.json()) as {
      sessionId: string;
      prompt?: string;
      myRegistration?: { registrationId: string; filterStatus: string } | null;
    }[];

    expect(items).toHaveLength(2);
    expect(items[0]?.prompt).toBe("Đề bài phiên 1");
    expect(items[0]?.myRegistration).toEqual({
      registrationId: REG_ID_1,
      kind: "INDIVIDUAL",
      teamId: null,
      primaryAxis: "TECH_DATA",
      secondaryAxis: "BUSINESS_MODEL",
      filterStatus: "ACCEPTED",
      confirmedAt: "2026-12-10T00:30:00.000Z",
    });
    expect(items[1]?.prompt).toBe("Đề bài phiên 2");
    expect(items[1]?.myRegistration).toBeNull();
    expect(regFindMany).toHaveBeenCalledTimes(1);
  });

  it("trả 403 ACCOUNT_SUSPENDED khi tài khoản SUSPENDED mang cookie phiên hợp lệ, còn Guest cookie không hợp lệ vẫn nhận 200", async () => {
    const { deps, dropFindMany, regFindMany } = makeFakeDeps({
      session: makeFakeSession("SUSPENDED"),
      sessions: [
        {
          id: SESSION_ID_1,
          competitionId: COMP_ID,
          startsAt: new Date("2026-12-12T13:00:00.000Z"),
          batch: 0,
          status: "SCHEDULED",
          promptSnapshot: "Đề bài",
        },
      ],
    });
    const handler = apiRoute(listDropSessionsEndpoint, createListDropSessionsHandler(deps));

    const suspendedRes = await handler(
      new Request(`${ORIGIN}/api/v1/drop-sessions`, {
        headers: { cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}` },
      }),
    );
    expect(suspendedRes.status).toBe(403);
    expect(((await suspendedRes.json()) as ErrorBody).errorCode).toBe("ACCOUNT_SUSPENDED");
    expect(dropFindMany).not.toHaveBeenCalled();
    expect(regFindMany).not.toHaveBeenCalled();

    const invalidGuest = makeFakeDeps({
      session: null,
      sessions: [
        {
          id: SESSION_ID_1,
          competitionId: COMP_ID,
          startsAt: new Date("2026-12-12T13:00:00.000Z"),
          batch: 0,
          status: "SCHEDULED",
          promptSnapshot: "Đề bài",
        },
      ],
    });
    const invalidGuestHandler = apiRoute(
      listDropSessionsEndpoint,
      createListDropSessionsHandler(invalidGuest.deps),
    );
    const guestRes = await invalidGuestHandler(
      new Request(`${ORIGIN}/api/v1/drop-sessions`, {
        headers: { cookie: `${SESSION_COOKIE}=expired-or-invalid` },
      }),
    );
    expect(guestRes.status).toBe(200);
    const items = (await guestRes.json()) as Record<string, unknown>[];
    expect("prompt" in (items[0] ?? {})).toBe(false);
    expect("myRegistration" in (items[0] ?? {})).toBe(false);
  });

  it("mặc định lọc phiên sắp tới (startsAt >= now) khi không truyền from và to", async () => {
    const { deps, dropFindMany } = makeFakeDeps({ sessions: [] });
    const handler = apiRoute(listDropSessionsEndpoint, createListDropSessionsHandler(deps));

    const defaultRes = await handler(new Request(`${ORIGIN}/api/v1/drop-sessions`));
    expect(defaultRes.status).toBe(200);
    const defaultWhere = (dropFindMany.mock.calls[0]?.[0] as { where: { startsAt?: unknown } })
      .where;
    expect(defaultWhere.startsAt).toEqual({ gte: NOW });

    const explicitToRes = await handler(
      new Request(`${ORIGIN}/api/v1/drop-sessions?to=2026-12-09T23:59:59.000Z`),
    );
    expect(explicitToRes.status).toBe(200);
    const explicitWhere = (dropFindMany.mock.calls[1]?.[0] as { where: { startsAt?: unknown } })
      .where;
    expect(explicitWhere.startsAt).toEqual({ lte: new Date("2026-12-09T23:59:59.000Z") });
  });
});
