import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";

import type { AdminOrganizerUnitDeps } from "./deps";
import { listAdminOrganizerUnitsEndpoint } from "./endpoints";
import { createListAdminOrganizerUnitsHandler } from "./handlers";

const NOW = new Date("2026-12-16T01:00:00.000Z");
const ADMIN_ID = "0193b000-0000-7000-8000-000000000001";
const UNIVERSITY_ID = "0193b000-0000-7000-8000-000000000101";
const UNIT_ID = "0193b000-0000-7000-8000-000000000201";
const SESSION_TOKEN = "test-session-token-admin-0123456789abcdef";
const ORIGIN = "http://localhost:3000";
const URL = `${ORIGIN}/api/v1/admin/organizer-units`;
const HEADERS: HeadersInit = { cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}` };
function session(role: "ADMIN" | "STAFF" | "STUDENT" = "ADMIN", suspended = false) {
  return {
    id: "0193b000-0000-7000-8000-000000000900",
    userId: ADMIN_ID,
    tokenHash: hashToken(SESSION_TOKEN),
    csrfSecretHash: hashToken(deriveCsrfToken(SESSION_TOKEN)),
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
      id: ADMIN_ID,
      email: "admin@udn.vn",
      schoolEmail: null,
      fullName: "Admin",
      authProvider: "GOOGLE",
      providerSubject: "admin-sub",
      systemRole: role,
      universityId: null,
      studentCode: null,
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: null,
      verifiedAt: NOW,
      accountStatus: suspended ? "SUSPENDED" : "ACTIVE",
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

const ROW = {
  id: UNIT_ID,
  universityId: UNIVERSITY_ID,
  university: { id: UNIVERSITY_ID, code: "DUT", name: "Đại học Bách khoa" },
  name: "CLB Robotics",
  unitType: "CLUB",
  contactName: "Nguyen An",
  contactEmail: "an@example.edu.vn",
  evidenceUrl: "https://example.edu.vn/evidence",
  evidenceFileKey: null,
  evidenceFileName: null,
  logoFileKey: null,
  status: "PENDING",
  reviewNote: null,
  reviewedAt: null,
  createdAt: NOW,
  submittedAt: NOW,
  suspendedAt: null,
  suspendedReason: null,
  parent: null,
  members: [],
  invitations: [],
};
const {
  parent: _parent,
  members: _members,
  invitations: _invitations,
  evidenceFileKey: _key,
  evidenceFileName: _name,
  logoFileKey: _logo,
  ...ROW_FIELDS
} = ROW;

function fixture(options: { user?: ReturnType<typeof session> | null; total?: number } = {}) {
  const user = options.user === undefined ? session() : options.user;
  const findMany = vi.fn().mockResolvedValue([ROW]);
  const count = vi.fn().mockResolvedValue(options.total ?? 1);
  const db = {
    authSession: {
      findUnique: vi.fn(({ where }: { where: { tokenHash: string } }) =>
        Promise.resolve(user?.tokenHash === where.tokenHash ? user : null),
      ),
    },
    organizerUnit: { findMany, count },
    $transaction: (input: Promise<unknown>[]) => Promise.all(input),
  } as unknown as PrismaClient;
  const deps: AdminOrganizerUnitDeps = { prisma: () => db, now: () => NOW };
  return { deps, findMany, count };
}

async function error(response: Response) {
  return (await response.json()) as ErrorBody;
}

describe("GET /api/v1/admin/organizer-units (API-118)", () => {
  const route = (deps: AdminOrganizerUnitDeps) =>
    apiRoute(listAdminOrganizerUnitsEndpoint, createListAdminOrganizerUnitsHandler(deps));

  it("đăng ký OpenAPI, lọc theo trường/trạng thái và phân trang ổn định", async () => {
    const { deps, findMany, count } = fixture({ total: 21 });
    const document = buildOpenApiDocument(apiEndpoints);
    const operation = document.paths?.["/api/v1/admin/organizer-units"]?.get;
    expect(operation?.operationId).toBe("API-118");
    expect((operation?.parameters as { name: string }[]).map(({ name }) => name)).toEqual(
      expect.arrayContaining(["status", "universityId", "page", "size"]),
    );

    const response = await route(deps)(
      new Request(`${URL}?status=PENDING&universityId=${UNIVERSITY_ID}&page=2&size=10`, {
        headers: HEADERS,
      }),
    );
    expect(response.status).toBe(200);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: "PENDING", universityId: UNIVERSITY_ID },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: 10,
        take: 10,
      }),
    );
    expect(count).toHaveBeenCalledWith({
      where: { status: "PENDING", universityId: UNIVERSITY_ID },
    });
    expect(await response.json()).toEqual({
      data: [
        {
          ...ROW_FIELDS,
          evidenceFile: null,
          logoUrl: null,
          autoApproveAt: null,
          hasLead: false,
          leadInvitation: null,
          parentUnit: null,
          createdAt: NOW.toISOString(),
          submittedAt: NOW.toISOString(),
        },
      ],
      meta: { page: 2, size: 10, total: 21, totalPages: 3 },
    });
  });

  it("yêu cầu Admin đang hoạt động", async () => {
    for (const [user, status, code] of [
      [null, 401, "UNAUTHENTICATED"],
      [session("STAFF"), 403, "FORBIDDEN"],
      [session("ADMIN", true), 403, "ACCOUNT_SUSPENDED"],
    ] as const) {
      const { deps, findMany } = fixture({ user });
      const response = await route(deps)(new Request(URL, { headers: HEADERS }));
      expect(response.status).toBe(status);
      expect((await error(response)).errorCode).toBe(code);
      expect(findMany).not.toHaveBeenCalled();
    }
  });

  it("từ chối filter sai và không lọc khi vắng mặt", async () => {
    const { deps, findMany } = fixture();
    const handler = route(deps);
    for (const search of ["status=UNKNOWN", "universityId=abc", "page=0", "size=101"]) {
      const response = await handler(new Request(`${URL}?${search}`, { headers: HEADERS }));
      expect(response.status).toBe(400);
      expect((await error(response)).hint).toBeTruthy();
    }
    const response = await handler(new Request(URL, { headers: HEADERS }));
    expect(response.status).toBe(200);
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {},
        skip: 0,
        take: 20,
      }),
    );
  });
});
