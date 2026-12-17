import type { ErrorBody } from "@ud-nexus/core";
import type { AuditLogRange, PrismaClient } from "@ud-nexus/db";
import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";

import type { AdminAuditLogDeps } from "./deps";
import { listAdminAuditLogsEndpoint, verifyAdminAuditLogIntegrityEndpoint } from "./endpoints";
import {
  createListAdminAuditLogsHandler,
  createVerifyAdminAuditLogIntegrityHandler,
} from "./handlers";

const NOW = new Date("2026-12-16T01:00:00.000Z");
const ORIGIN = "http://localhost:3000";
const ADMIN_ID = "0193b000-0000-7000-8000-000000000001";
const TARGET_ID = "0193b000-0000-7000-8000-000000000201";
const CORRELATION_ID = "0193b000-0000-7000-8000-000000000301";
const SESSION_TOKEN = "test-session-token-admin-0123456789abcdef";
const CSRF_TOKEN = deriveCsrfToken(SESSION_TOKEN);
const LIST_URL = `${ORIGIN}/api/v1/admin/audit-logs`;
const INTEGRITY_URL = `${ORIGIN}/api/v1/admin/audit-logs/integrity`;

function makeFakeSession(
  options: {
    systemRole?: "ADMIN" | "STAFF" | "STUDENT";
    accountStatus?: "ACTIVE" | "SUSPENDED";
  } = {},
) {
  return {
    id: "0193b000-0000-7000-8000-000000000900",
    userId: ADMIN_ID,
    tokenHash: hashToken(SESSION_TOKEN),
    csrfSecretHash: hashToken(CSRF_TOKEN),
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
      fullName: "Quản trị viên ĐHĐN",
      authProvider: "GOOGLE",
      providerSubject: "admin-sub",
      systemRole: options.systemRole ?? "ADMIN",
      universityId: null,
      studentCode: null,
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: null,
      verifiedAt: NOW,
      accountStatus: options.accountStatus ?? "ACTIVE",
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

const AUDIT_ROW = {
  id: 42n,
  actorId: ADMIN_ID,
  actorRole: "ADMIN",
  action: "EMAIL_DOMAIN_CREATED",
  targetType: "EMAIL_DOMAIN",
  targetId: TARGET_ID,
  reason: null,
  beforeData: null,
  afterData: { domain: "sv1.dut.udn.vn", isActive: true },
  ipAddress: null,
  correlationId: CORRELATION_ID,
  createdAt: new Date("2026-12-15T03:04:05.678Z"),
  prevHash: "0".repeat(64),
  rowHash: "a".repeat(64),
};

function makeFakeDeps(options: { session?: ReturnType<typeof makeFakeSession> | null } = {}) {
  const session = options.session === undefined ? makeFakeSession() : options.session;
  const findManyArgs: unknown[] = [];
  const countArgs: unknown[] = [];
  const verifyRanges: AuditLogRange[] = [];
  const prisma = {
    authSession: {
      findUnique: ({ where }: { where: { tokenHash: string } }) =>
        Promise.resolve(session !== null && session.tokenHash === where.tokenHash ? session : null),
    },
    auditLog: {
      findMany: (args: unknown) => {
        findManyArgs.push(args);
        return Promise.resolve([AUDIT_ROW]);
      },
      count: (args: unknown) => {
        countArgs.push(args);
        return Promise.resolve(21);
      },
    },
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
  } as unknown as PrismaClient;

  const deps: AdminAuditLogDeps = {
    prisma: () => prisma,
    now: () => NOW,
    verifyIntegrity: (_prisma, range) => {
      verifyRanges.push(range);
      return Promise.resolve({ valid: false, checkedCount: 3, firstBrokenId: "7" });
    },
  };
  return { deps, findManyArgs, countArgs, verifyRanges };
}

const adminHeaders: HeadersInit = { cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}` };

async function readError(response: Response): Promise<ErrorBody> {
  return (await response.json()) as ErrorBody;
}

describe("OpenAPI hợp đồng A04 (API-127, API-128)", () => {
  it("khai báo hai operation chỉ đọc, không có phương thức ghi trên audit-logs", () => {
    const doc = buildOpenApiDocument(apiEndpoints);
    const list = doc.paths?.["/api/v1/admin/audit-logs"];
    const integrity = doc.paths?.["/api/v1/admin/audit-logs/integrity"];

    expect(list?.get?.operationId).toBe("API-127");
    expect(integrity?.get?.operationId).toBe("API-128");
    for (const path of [list, integrity]) {
      expect(path?.post).toBeUndefined();
      expect(path?.put).toBeUndefined();
      expect(path?.patch).toBeUndefined();
      expect(path?.delete).toBeUndefined();
    }
    const names = ((list?.get?.parameters ?? []) as { name: string }[]).map((p) => p.name);
    expect(names).toEqual(
      expect.arrayContaining(["actorId", "action", "targetType", "from", "to", "page", "size"]),
    );
  });
});

describe.each([
  ["API-127", listAdminAuditLogsEndpoint, LIST_URL],
  ["API-128", verifyAdminAuditLogIntegrityEndpoint, INTEGRITY_URL],
] as const)("phân quyền %s", (_name, endpoint, url) => {
  function route(deps: AdminAuditLogDeps) {
    return endpoint === listAdminAuditLogsEndpoint
      ? apiRoute(listAdminAuditLogsEndpoint, createListAdminAuditLogsHandler(deps))
      : apiRoute(
          verifyAdminAuditLogIntegrityEndpoint,
          createVerifyAdminAuditLogIntegrityHandler(deps),
        );
  }

  it("trả 401 UNAUTHENTICATED khi chưa đăng nhập", async () => {
    const { deps, findManyArgs, verifyRanges } = makeFakeDeps({ session: null });
    const response = await route(deps)(new Request(url));
    expect(response.status).toBe(401);
    expect((await readError(response)).errorCode).toBe("UNAUTHENTICATED");
    expect(findManyArgs).toHaveLength(0);
    expect(verifyRanges).toHaveLength(0);
  });

  it.each(["STUDENT", "STAFF"] as const)("trả 403 FORBIDDEN với vai trò %s", async (role) => {
    const { deps, findManyArgs, verifyRanges } = makeFakeDeps({
      session: makeFakeSession({ systemRole: role }),
    });
    const response = await route(deps)(new Request(url, { headers: adminHeaders }));
    expect(response.status).toBe(403);
    expect((await readError(response)).errorCode).toBe("FORBIDDEN");
    expect(findManyArgs).toHaveLength(0);
    expect(verifyRanges).toHaveLength(0);
  });

  it("trả 403 ACCOUNT_SUSPENDED khi Admin bị đình chỉ", async () => {
    const { deps } = makeFakeDeps({ session: makeFakeSession({ accountStatus: "SUSPENDED" }) });
    const response = await route(deps)(new Request(url, { headers: adminHeaders }));
    expect(response.status).toBe(403);
    expect((await readError(response)).errorCode).toBe("ACCOUNT_SUSPENDED");
  });

  it("trả 400 VALIDATION_ERROR kèm hint khi `to` trước `from` hoặc mốc thời gian sai định dạng", async () => {
    const { deps } = makeFakeDeps();
    for (const search of [
      "from=2026-12-16T00:00:00Z&to=2026-12-15T00:00:00Z",
      "from=16-12-2026",
      "to=2026-12-16T00:00:00",
    ]) {
      const response = await route(deps)(
        new Request(`${url}?${search}`, { headers: adminHeaders }),
      );
      const body = await readError(response);
      expect(response.status).toBe(400);
      expect(body.errorCode).toBe("VALIDATION_ERROR");
      expect(body.hint).toBeTruthy();
    }
  });
});

describe("GET /api/v1/admin/audit-logs (API-127)", () => {
  it("lọc actorId/action/targetType/from/to, phân trang theo id giảm dần và trả id dạng chuỗi", async () => {
    const { deps, findManyArgs, countArgs } = makeFakeDeps();
    const list = apiRoute(listAdminAuditLogsEndpoint, createListAdminAuditLogsHandler(deps));
    const search = new URLSearchParams({
      actorId: ADMIN_ID,
      action: "EMAIL_DOMAIN_CREATED",
      targetType: "EMAIL_DOMAIN",
      from: "2026-12-15T00:00:00+07:00",
      to: "2026-12-16T00:00:00Z",
      page: "2",
      size: "10",
    });

    const response = await list(new Request(`${LIST_URL}?${search}`, { headers: adminHeaders }));
    expect(response.status).toBe(200);
    const where = {
      actorId: ADMIN_ID,
      action: "EMAIL_DOMAIN_CREATED",
      targetType: "EMAIL_DOMAIN",
      createdAt: {
        gte: new Date("2026-12-14T17:00:00.000Z"),
        lte: new Date("2026-12-16T00:00:00.000Z"),
      },
    };
    expect(findManyArgs).toEqual([
      expect.objectContaining({ where, orderBy: { id: "desc" }, skip: 10, take: 10 }),
    ]);
    expect(countArgs).toEqual([{ where }]);
    expect(await response.json()).toEqual({
      data: [
        {
          ...AUDIT_ROW,
          id: "42",
          createdAt: "2026-12-15T03:04:05.678Z",
        },
      ],
      meta: { page: 2, size: 10, total: 21, totalPages: 3 },
    });
  });

  it("không lọc khi bỏ trống tham số và từ chối mã hành động sai định dạng", async () => {
    const { deps, findManyArgs } = makeFakeDeps();
    const list = apiRoute(listAdminAuditLogsEndpoint, createListAdminAuditLogsHandler(deps));

    expect((await list(new Request(LIST_URL, { headers: adminHeaders }))).status).toBe(200);
    expect(findManyArgs).toEqual([expect.objectContaining({ where: {}, skip: 0, take: 20 })]);

    for (const search of ["action=email_domain_created", "targetType=x;drop", "actorId=abc"]) {
      const response = await list(new Request(`${LIST_URL}?${search}`, { headers: adminHeaders }));
      expect(response.status).toBe(400);
    }
  });
});

describe("GET /api/v1/admin/audit-logs/integrity (API-128)", () => {
  it("chuyển khoảng thời gian cho bộ kiểm chuỗi và trả {valid, checkedCount, firstBrokenId}", async () => {
    const { deps, verifyRanges } = makeFakeDeps();
    const verify = apiRoute(
      verifyAdminAuditLogIntegrityEndpoint,
      createVerifyAdminAuditLogIntegrityHandler(deps),
    );

    const response = await verify(
      new Request(`${INTEGRITY_URL}?from=2026-12-15T00:00:00Z&to=2026-12-16T00:00:00Z`, {
        headers: adminHeaders,
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ valid: false, checkedCount: 3, firstBrokenId: "7" });
    expect(verifyRanges).toEqual([
      { from: new Date("2026-12-15T00:00:00Z"), to: new Date("2026-12-16T00:00:00Z") },
    ]);

    await verify(new Request(INTEGRITY_URL, { headers: adminHeaders }));
    expect(verifyRanges[1]).toEqual({});
  });
});
