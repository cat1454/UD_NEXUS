import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";

import type { AdminUserDeps } from "./deps";
import { listAdminUsersVerificationEndpoint, verifyAdminUserEndpoint } from "./endpoints";
import { createListAdminUsersVerificationHandler, createVerifyAdminUserHandler } from "./handlers";

const NOW = new Date("2026-12-18T01:00:00.000Z");
const ORIGIN = "http://localhost:3000";
const USER_ID = "0193b000-0000-7000-8000-000000000111";
const ADMIN_ID = "0193b000-0000-7000-8000-000000000001";
const UNIVERSITY_ID = "0193b000-0000-7000-8000-000000000101";
const TOKEN = "test-session-token-admin-0123456789abcdef";
const LIST_URL = `${ORIGIN}/api/v1/admin/users`;
const PATCH_URL = `${LIST_URL}/${USER_ID}/verification`;
const READ_HEADERS: HeadersInit = { cookie: `${SESSION_COOKIE}=${TOKEN}` };
const WRITE_HEADERS: HeadersInit = {
  ...READ_HEADERS,
  "content-type": "application/json",
  "x-csrf-token": deriveCsrfToken(TOKEN),
};

function makeSession(role: "ADMIN" | "STAFF" | "STUDENT" = "ADMIN", suspended = false) {
  return {
    id: "0193b000-0000-7000-8000-000000000900",
    userId: ADMIN_ID,
    tokenHash: hashToken(TOKEN),
    csrfSecretHash: hashToken(deriveCsrfToken(TOKEN)),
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

const USER = {
  id: USER_ID,
  fullName: "Nguyen An",
  email: "an@gmail.com",
  studentCode: "102240001",
  identityVersion: 1,
  adminRejectedVersion: null,
  verificationStatus: "UNVERIFIED",
  universityId: UNIVERSITY_ID,
  university: { id: UNIVERSITY_ID, code: "DUT", name: "Dai hoc Bach khoa", isActive: true },
  accountStatus: "ACTIVE",
  verifiedById: null,
  verifiedAt: null,
  createdAt: NOW,
};
type Subject = Omit<
  typeof USER,
  "studentCode" | "universityId" | "verifiedById" | "verifiedAt" | "university"
> & {
  studentCode: string | null;
  universityId: string | null;
  verifiedById: string | null;
  verifiedAt: Date | null;
  university: { id: string; code: string; name: string; isActive: boolean } | null;
  accountStatus: string;
};

function fixture(
  options: {
    session?: ReturnType<typeof makeSession> | null;
    subject?: Subject | null;
  } = {},
) {
  const userFindMany = vi.fn().mockResolvedValue([USER]);
  const userCount = vi.fn().mockResolvedValue(31);
  const userFindFirst = vi
    .fn()
    .mockResolvedValue(options.subject === undefined ? USER : options.subject);
  const userUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
  const recordAudit = vi.fn().mockResolvedValue({ id: 7n });
  const notifyStudent = vi.fn().mockResolvedValue(undefined);
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    user: { findFirst: userFindFirst, updateMany: userUpdateMany },
  };
  const transaction = (input: Promise<unknown>[] | ((client: typeof tx) => Promise<unknown>)) =>
    typeof input === "function" ? input(tx) : Promise.all(input);
  const activeSession = options.session === undefined ? makeSession() : options.session;
  const prisma = {
    authSession: {
      findUnique: vi.fn(({ where }: { where: { tokenHash: string } }) =>
        Promise.resolve(
          activeSession !== null && activeSession.tokenHash === where.tokenHash
            ? activeSession
            : null,
        ),
      ),
    },
    user: { findMany: userFindMany, count: userCount },
    $transaction: transaction,
  } as unknown as PrismaClient;
  const deps: AdminUserDeps = {
    prisma: () => prisma,
    now: () => NOW,
    recordAudit,
    notifyStudent,
  };
  return {
    deps,
    userFindMany,
    userCount,
    userFindFirst,
    userUpdateMany,
    recordAudit,
    notifyStudent,
  };
}

async function readError(response: Response) {
  return (await response.json()) as ErrorBody;
}

describe("API-120 Admin verification", () => {
  it("publishes GET/PATCH OpenAPI operations", () => {
    const document = buildOpenApiDocument(apiEndpoints);
    expect(document.paths?.["/api/v1/admin/users"]?.get?.operationId).toBe("API-120-GET");
    expect(document.paths?.["/api/v1/admin/users/{userId}/verification"]?.patch?.operationId).toBe(
      "API-120-PATCH",
    );
  });

  it("requires an active Admin session for list and review", async () => {
    for (const [session, status, code] of [
      [null, 401, "UNAUTHENTICATED"],
      [makeSession("STAFF"), 403, "FORBIDDEN"],
      [makeSession("ADMIN", true), 403, "ACCOUNT_SUSPENDED"],
    ] as const) {
      const { deps, userFindMany, userFindFirst } = fixture({ session });
      const get = apiRoute(
        listAdminUsersVerificationEndpoint,
        createListAdminUsersVerificationHandler(deps),
      );
      const patch = apiRoute(verifyAdminUserEndpoint, createVerifyAdminUserHandler(deps));
      const listResponse = await get(new Request(LIST_URL, { headers: READ_HEADERS }));
      expect(listResponse.status).toBe(status);
      expect((await readError(listResponse)).errorCode).toBe(code);
      const patchResponse = await patch(
        new Request(PATCH_URL, {
          method: "PATCH",
          headers: WRITE_HEADERS,
          body: JSON.stringify({ decision: "VERIFY", reason: "Đã đối chiếu" }),
        }),
        { params: Promise.resolve({ userId: USER_ID }) },
      );
      expect(patchResponse.status).toBe(status);
      expect((await readError(patchResponse)).errorCode).toBe(code);
      expect(userFindMany).not.toHaveBeenCalled();
      expect(userFindFirst).not.toHaveBeenCalled();
    }
  });

  it("filters consented STUDENT records, keyword and university, with stable pagination", async () => {
    const { deps, userFindMany, userCount } = fixture();
    const get = apiRoute(
      listAdminUsersVerificationEndpoint,
      createListAdminUsersVerificationHandler(deps),
    );
    const response = await get(
      new Request(
        `${LIST_URL}?verificationStatus=UNVERIFIED&universityId=${UNIVERSITY_ID}&keyword=an_1&page=2&size=10`,
        { headers: READ_HEADERS },
      ),
    );
    expect(response.status).toBe(200);
    const args = userFindMany.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      orderBy: unknown;
      skip: number;
      take: number;
    };
    expect(args.where).toMatchObject({
      systemRole: "STUDENT",
      anonymizedAt: null,
      verificationStatus: "UNVERIFIED",
      universityId: UNIVERSITY_ID,
      AND: [
        {
          consentRecords: {
            some: { purpose: "CORE_PROCESSING", policyVersion: "2026.12", withdrawnAt: null },
          },
        },
        {
          consentRecords: {
            some: { purpose: "STUDENT_CODE", policyVersion: "2026.12", withdrawnAt: null },
          },
        },
      ],
      OR: expect.arrayContaining([
        { fullName: { contains: "an\\_1", mode: "insensitive" } },
        { email: { contains: "an\\_1", mode: "insensitive" } },
        { studentCode: { contains: "an\\_1", mode: "insensitive" } },
      ]) as unknown,
    });
    expect(args).toMatchObject({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: 10,
      take: 10,
    });
    expect(userCount).toHaveBeenCalledWith({ where: args.where });
    expect(await response.json()).toMatchObject({
      meta: { page: 2, size: 10, total: 31, totalPages: 4 },
    });
  });

  it("marks a rejected profile as awaiting changes only for the rejected identity version", async () => {
    const { deps, userFindMany } = fixture();
    userFindMany.mockResolvedValue([
      USER,
      { ...USER, adminRejectedVersion: 1 },
      { ...USER, adminRejectedVersion: 1, identityVersion: 2 },
      { ...USER, adminRejectedVersion: 1, verificationStatus: "MANUALLY_VERIFIED" },
    ]);
    const get = apiRoute(
      listAdminUsersVerificationEndpoint,
      createListAdminUsersVerificationHandler(deps),
    );

    const response = await get(new Request(LIST_URL, { headers: READ_HEADERS }));
    expect(response.status).toBe(200);
    const { data } = (await response.json()) as { data: { awaitingIdentityUpdate: boolean }[] };
    expect(data.map((item) => item.awaitingIdentityUpdate)).toEqual([false, true, false, false]);
    for (const item of data) {
      expect(item).not.toHaveProperty("identityVersion");
      expect(item).not.toHaveProperty("adminRejectedVersion");
    }
  });

  it("verifies only UNVERIFIED STUDENT data and writes a minimal audit atomically", async () => {
    const { deps, userUpdateMany, recordAudit, notifyStudent } = fixture();
    const patch = apiRoute(verifyAdminUserEndpoint, createVerifyAdminUserHandler(deps));
    const response = await patch(
      new Request(PATCH_URL, {
        method: "PATCH",
        headers: WRITE_HEADERS,
        body: JSON.stringify({ decision: "VERIFY", reason: "Đã đối chiếu" }),
      }),
      { params: Promise.resolve({ userId: USER_ID }) },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      userId: USER_ID,
      decision: "VERIFY",
      verificationStatus: "MANUALLY_VERIFIED",
      reason: "Đã đối chiếu",
      universityId: UNIVERSITY_ID,
      studentCode: USER.studentCode,
      verifiedById: ADMIN_ID,
      verifiedAt: NOW.toISOString(),
    });
    expect(userUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          systemRole: "STUDENT",
          verificationStatus: "UNVERIFIED",
        }) as unknown,
        data: { verificationStatus: "MANUALLY_VERIFIED", verifiedById: ADMIN_ID, verifiedAt: NOW },
      }),
    );
    expect(recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: "STUDENT_VERIFIED",
        reason: "Đã đối chiếu",
        beforeData: { universityId: UNIVERSITY_ID, verificationStatus: "UNVERIFIED" },
        afterData: {
          universityId: UNIVERSITY_ID,
          verificationStatus: "MANUALLY_VERIFIED",
          verifiedById: ADMIN_ID,
        },
      }),
    );
    expect(JSON.stringify(recordAudit.mock.calls[0])).not.toMatch(/102240001|an@gmail\.com/);
    expect(notifyStudent).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({ userId: USER_ID, auditId: 7n, decision: "VERIFY" }),
    );
  });

  it("rejects with an audit reason without updating identity, and blocks repeat decisions", async () => {
    const { deps, userUpdateMany, recordAudit, notifyStudent } = fixture();
    const patch = apiRoute(verifyAdminUserEndpoint, createVerifyAdminUserHandler(deps));
    const rejected = await patch(
      new Request(PATCH_URL, {
        method: "PATCH",
        headers: WRITE_HEADERS,
        body: JSON.stringify({ decision: "REJECT", reason: "MSSV không khớp" }),
      }),
      { params: Promise.resolve({ userId: USER_ID }) },
    );
    expect(rejected.status).toBe(200);
    expect(await rejected.json()).toMatchObject({
      verificationStatus: "UNVERIFIED",
      reason: "MSSV không khớp",
    });
    expect(userUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { adminRejectedVersion: 1 } }),
    );
    expect(recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: "STUDENT_VERIFICATION_REJECTED",
        reason: "MSSV không khớp",
      }),
    );
    expect(notifyStudent).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({
        userId: USER_ID,
        auditId: 7n,
        decision: "REJECT",
        reason: "MSSV không khớp",
      }),
    );

    const missingReason = await patch(
      new Request(PATCH_URL, {
        method: "PATCH",
        headers: WRITE_HEADERS,
        body: JSON.stringify({ decision: "REJECT" }),
      }),
      { params: Promise.resolve({ userId: USER_ID }) },
    );
    expect(missingReason.status).toBe(400);

    const verified = fixture({ subject: { ...USER, verificationStatus: "DOMAIN_VERIFIED" } });
    const repeat = await apiRoute(
      verifyAdminUserEndpoint,
      createVerifyAdminUserHandler(verified.deps),
    )(
      new Request(PATCH_URL, {
        method: "PATCH",
        headers: WRITE_HEADERS,
        body: JSON.stringify({ decision: "REJECT", reason: "Lý do" }),
      }),
      { params: Promise.resolve({ userId: USER_ID }) },
    );
    expect(repeat.status).toBe(409);
    expect(verified.userUpdateMany).not.toHaveBeenCalled();
  });

  it("hides missing-consent/anonymized subjects and blocks invalid verify records", async () => {
    for (const subject of [null]) {
      const { deps } = fixture({ subject });
      const response = await apiRoute(verifyAdminUserEndpoint, createVerifyAdminUserHandler(deps))(
        new Request(PATCH_URL, {
          method: "PATCH",
          headers: WRITE_HEADERS,
          body: JSON.stringify({ decision: "VERIFY", reason: "Đã đối chiếu" }),
        }),
        { params: Promise.resolve({ userId: USER_ID }) },
      );
      expect(response.status).toBe(404);
    }
    for (const subject of [
      { ...USER, accountStatus: "SUSPENDED" },
      { ...USER, universityId: null },
      { ...USER, studentCode: null },
      { ...USER, university: { ...USER.university, isActive: false } },
    ]) {
      const { deps, userUpdateMany, recordAudit } = fixture({ subject });
      const response = await apiRoute(verifyAdminUserEndpoint, createVerifyAdminUserHandler(deps))(
        new Request(PATCH_URL, {
          method: "PATCH",
          headers: WRITE_HEADERS,
          body: JSON.stringify({ decision: "VERIFY", reason: "Đã đối chiếu" }),
        }),
        { params: Promise.resolve({ userId: USER_ID }) },
      );
      expect(response.status).toBe(409);
      expect(userUpdateMany).not.toHaveBeenCalled();
      expect(recordAudit).not.toHaveBeenCalled();
    }
  });
});
