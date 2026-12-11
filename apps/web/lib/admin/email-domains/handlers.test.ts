import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";
import { listUniversitiesEndpoint } from "@/lib/me/endpoints";
import { createListUniversitiesHandler } from "@/lib/me/handlers";

import type { AdminEmailDomainDeps, EmailDomainAuditEntry } from "./deps";
import {
  createAdminEmailDomainEndpoint,
  listAdminEmailDomainsEndpoint,
  updateAdminEmailDomainEndpoint,
} from "./endpoints";
import {
  createCreateAdminEmailDomainHandler,
  createListAdminEmailDomainsHandler,
  createUpdateAdminEmailDomainHandler,
} from "./handlers";

const NOW = new Date("2026-12-10T01:00:00.000Z");
const ORIGIN = "http://localhost:3000";
const ADMIN_ID = "0193b000-0000-7000-8000-000000000001";
const STUDENT_ID = "0193b000-0000-7000-8000-000000000002";
const STAFF_ID = "0193b000-0000-7000-8000-000000000003";
const DUT_ID = "0193b000-0000-7000-8000-000000000101";
const VKU_ID = "0193b000-0000-7000-8000-000000000102";
const DOMAIN_ID = "0193b000-0000-7000-8000-000000000201";
const SESSION_TOKEN = "test-session-token-admin-0123456789abcdef";
const CSRF_TOKEN = deriveCsrfToken(SESSION_TOKEN);

interface FakeSessionOptions {
  readonly userId?: string;
  readonly systemRole?: "ADMIN" | "STAFF" | "STUDENT";
  readonly accountStatus?: "ACTIVE" | "ANON_RESTRICTED" | "SUSPENDED";
  readonly anonymizedAt?: Date | null;
}

function makeFakeSession(options: FakeSessionOptions = {}) {
  return {
    id: "0193b000-0000-7000-8000-000000000900",
    userId: options.userId ?? ADMIN_ID,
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
      id: options.userId ?? ADMIN_ID,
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
      anonymizedAt: options.anonymizedAt ?? null,
      bio: null,
      createdAt: NOW,
      updatedAt: NOW,
    },
  };
}

interface FakeDomainRecord {
  id: string;
  domain: string;
  universityId: string;
  accountType: "STUDENT" | "STAFF";
  provider: "GOOGLE" | "MICROSOFT";
  tenantId: string | null;
  isActive: boolean;
  updatedById: string | null;
  updatedAt: Date;
  university: { id: string; code: string; name: string; isActive: boolean };
}

function makeFakeDeps(options?: {
  session?: ReturnType<typeof makeFakeSession> | null;
  universities?: { id: string; code: string; name: string; isActive: boolean }[];
  domains?: FakeDomainRecord[];
  simulateUniqueViolation?: boolean;
}) {
  const audits: EmailDomainAuditEntry[] = [];
  const universities = options?.universities ?? [
    { id: DUT_ID, code: "DUT", name: "Trường ĐH Bách khoa - ĐHĐN", isActive: true },
    { id: VKU_ID, code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn", isActive: true },
  ];
  const domains = [...(options?.domains ?? [])];
  const activeSession = options?.session === undefined ? makeFakeSession() : options.session;

  const emailDomainDelegate = {
    findMany: () => Promise.resolve(domains),
    count: () => Promise.resolve(domains.length),
    findFirst: ({ where }: { where?: { domain?: string } }) =>
      Promise.resolve(domains.find((d) => d.domain === where?.domain) ?? null),
    findUnique: ({ where }: { where: { id: string } }) =>
      Promise.resolve(domains.find((d) => d.id === where.id) ?? null),
    create: ({
      data,
    }: {
      data: {
        domain: string;
        universityId: string;
        accountType: "STUDENT" | "STAFF";
        provider: "GOOGLE" | "MICROSOFT";
        tenantId: string | null;
        isActive: boolean;
        updatedById: string;
        updatedAt: Date;
      };
    }) => {
      if (options?.simulateUniqueViolation) {
        const err = Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        return Promise.reject(err);
      }
      const uni = universities.find((u) => u.id === data.universityId)!;
      const created: FakeDomainRecord = {
        id: DOMAIN_ID,
        ...data,
        university: uni,
      };
      domains.push(created);
      return Promise.resolve(created);
    },
    update: ({
      where,
      data,
    }: {
      where: { id: string };
      data: Partial<Omit<FakeDomainRecord, "id" | "domain" | "universityId" | "university">>;
    }) => {
      const target = domains.find((d) => d.id === where.id)!;
      Object.assign(target, data);
      return Promise.resolve(target);
    },
  };

  const prisma = {
    authSession: {
      findUnique: ({ where }: { where: { tokenHash: string } }) =>
        Promise.resolve(
          activeSession !== null && activeSession.tokenHash === where.tokenHash
            ? activeSession
            : null,
        ),
    },
    university: {
      findMany: () =>
        Promise.resolve(
          universities
            .filter((u) => u.isActive)
            .sort((a, b) => a.code.localeCompare(b.code))
            .map(({ id, code, name }) => ({ id, code, name })),
        ),
      findUnique: ({ where }: { where: { id: string } }) =>
        Promise.resolve(universities.find((u) => u.id === where.id) ?? null),
    },
    emailDomain: emailDomainDelegate,
    $transaction: (arg: unknown) => {
      if (Array.isArray(arg)) return Promise.all(arg);
      const fn = arg as (tx: unknown) => Promise<unknown>;
      return fn({
        university: prisma.university,
        emailDomain: emailDomainDelegate,
      });
    },
  } as unknown as PrismaClient;

  const deps: AdminEmailDomainDeps = {
    prisma: () => prisma,
    now: () => NOW,
    recordAudit: (_tx, entry) => {
      audits.push(entry);
    },
  };

  return { deps, audits, domains, prisma };
}

function adminHeaders(withCsrf = true): HeadersInit {
  return {
    cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}`,
    ...(withCsrf ? { [CSRF_HEADER]: CSRF_TOKEN } : {}),
    "content-type": "application/json",
  };
}

async function readError(response: Response): Promise<ErrorBody> {
  return (await response.json()) as ErrorBody;
}

describe("OpenAPI hợp đồng A02 (API-15, API-121, API-122)", () => {
  it("sinh tài liệu OpenAPI 3.1 đầy đủ cho cả 4 operation không trùng operationId", () => {
    const doc = buildOpenApiDocument(apiEndpoints);

    expect(apiEndpoints.filter((e) => e.operationId === "API-15")).toHaveLength(1);
    expect(doc.paths?.["/api/v1/universities"]?.get?.operationId).toBe("API-15");
    expect(doc.paths?.["/api/v1/admin/email-domains"]?.get?.operationId).toBe("API-121-GET");
    expect(doc.paths?.["/api/v1/admin/email-domains"]?.post?.operationId).toBe("API-121-POST");
    expect(doc.paths?.["/api/v1/admin/email-domains/{domainId}"]?.patch?.operationId).toBe(
      "API-122",
    );

    const isActiveParam = (
      (doc.paths?.["/api/v1/admin/email-domains"]?.get?.parameters ?? []) as {
        name: string;
        schema: Record<string, unknown>;
      }[]
    ).find((p) => p.name === "isActive");
    expect(isActiveParam?.schema).toMatchObject({ type: "boolean" });
    expect(isActiveParam?.schema).not.toHaveProperty("anyOf");
  });
});

describe("GET /api/v1/universities (API-15)", () => {
  it("trả danh sách trường đang kích hoạt theo thứ tự mã trường cho cả Guest", async () => {
    const { prisma } = makeFakeDeps({
      session: null,
      universities: [
        { id: VKU_ID, code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn", isActive: true },
        { id: DUT_ID, code: "DUT", name: "Trường ĐH Bách khoa - ĐHĐN", isActive: true },
        {
          id: "0193b000-0000-7000-8000-000000000199",
          code: "OLD",
          name: "Trường ngừng hoạt động",
          isActive: false,
        },
      ],
    });
    const handler = apiRoute(
      listUniversitiesEndpoint,
      createListUniversitiesHandler({ prisma: () => prisma }),
    );

    const response = await handler(new Request(`${ORIGIN}/api/v1/universities`));
    const body = (await response.json()) as { id: string; code: string; name: string }[];

    expect(response.status).toBe(200);
    expect(body.map((u) => u.code)).toEqual(["DUT", "VKU"]);
  });
});

describe("phân quyền và kiểm tra phiên trên API-121 & API-122", () => {
  it("trả 401 UNAUTHENTICATED khi chưa đăng nhập", async () => {
    const { deps } = makeFakeDeps({ session: null });
    const list = apiRoute(listAdminEmailDomainsEndpoint, createListAdminEmailDomainsHandler(deps));

    const response = await list(new Request(`${ORIGIN}/api/v1/admin/email-domains`));
    expect(response.status).toBe(401);
    expect((await readError(response)).errorCode).toBe("UNAUTHENTICATED");
  });

  it.each([
    ["STUDENT", STUDENT_ID],
    ["STAFF", STAFF_ID],
  ] as const)("trả 403 FORBIDDEN khi người gọi có vai trò %s", async (role, userId) => {
    const { deps } = makeFakeDeps({
      session: makeFakeSession({ userId, systemRole: role }),
    });
    const list = apiRoute(listAdminEmailDomainsEndpoint, createListAdminEmailDomainsHandler(deps));
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(deps),
    );

    const getRes = await list(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, { headers: adminHeaders(false) }),
    );
    expect(getRes.status).toBe(403);
    expect((await readError(getRes)).errorCode).toBe("FORBIDDEN");

    const postRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({
          domain: "sv1.dut.udn.vn",
          universityId: DUT_ID,
          accountType: "STUDENT",
          provider: "MICROSOFT",
        }),
      }),
    );
    expect(postRes.status).toBe(403);
    expect((await readError(postRes)).errorCode).toBe("FORBIDDEN");
  });

  it("trả 403 CSRF_INVALID khi POST/PATCH thiếu X-CSRF-Token", async () => {
    const { deps } = makeFakeDeps();
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(deps),
    );

    const response = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: adminHeaders(false),
        body: JSON.stringify({
          domain: "sv1.dut.udn.vn",
          universityId: DUT_ID,
          accountType: "STUDENT",
          provider: "MICROSOFT",
        }),
      }),
    );
    expect(response.status).toBe(403);
    expect((await readError(response)).errorCode).toBe("CSRF_INVALID");
  });

  it("trả 403 ACCOUNT_SUSPENDED khi tài khoản bị đình chỉ", async () => {
    const { deps } = makeFakeDeps({
      session: makeFakeSession({ accountStatus: "SUSPENDED" }),
    });
    const list = apiRoute(listAdminEmailDomainsEndpoint, createListAdminEmailDomainsHandler(deps));

    const response = await list(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, { headers: adminHeaders(false) }),
    );
    expect(response.status).toBe(403);
    expect((await readError(response)).errorCode).toBe("ACCOUNT_SUSPENDED");
  });
});

describe("POST /api/v1/admin/email-domains (API-121)", () => {
  it("chuẩn hóa tên miền chữ thường, lưu tenantId Microsoft 365 và ghi audit EMAIL_DOMAIN_CREATED", async () => {
    const { deps, audits } = makeFakeDeps();
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(deps),
    );

    const response = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: {
          ...adminHeaders(true),
          "x-correlation-id": "corr-t027-create-01",
        },
        body: JSON.stringify({
          domain: "  @SV1.DUT.UDN.VN ",
          universityId: DUT_ID,
          accountType: "STUDENT",
          provider: "MICROSOFT",
          tenantId: " 11111111-2222-3333-4444-555555555555 ",
        }),
      }),
    );
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(201);
    expect(body).toMatchObject({
      id: DOMAIN_ID,
      domain: "sv1.dut.udn.vn",
      universityId: DUT_ID,
      accountType: "STUDENT",
      provider: "MICROSOFT",
      tenantId: "11111111-2222-3333-4444-555555555555",
      isActive: true,
      updatedById: ADMIN_ID,
      updatedAt: NOW.toISOString(),
    });

    expect(audits).toEqual([
      {
        actorId: ADMIN_ID,
        actorRole: "ADMIN",
        action: "EMAIL_DOMAIN_CREATED",
        targetType: "EMAIL_DOMAIN",
        targetId: DOMAIN_ID,
        correlationId: "corr-t027-create-01",
        beforeData: null,
        afterData: {
          universityId: DUT_ID,
          domain: "sv1.dut.udn.vn",
          accountType: "STUDENT",
          provider: "MICROSOFT",
          tenantId: "11111111-2222-3333-4444-555555555555",
          isActive: true,
        },
      },
    ]);
  });

  it("chặn thêm gmail.com với 400 VALIDATION_ERROR kèm hint (ADR-22)", async () => {
    const { deps, audits } = makeFakeDeps();
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(deps),
    );

    const response = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({
          domain: "gmail.com",
          universityId: VKU_ID,
          accountType: "STUDENT",
          provider: "GOOGLE",
        }),
      }),
    );
    const error = await readError(response);

    expect(response.status).toBe(400);
    expect(error.errorCode).toBe("VALIDATION_ERROR");
    expect(error.hint.length).toBeGreaterThan(0);
    expect(audits).toHaveLength(0);
  });

  it("trả 404 NOT_FOUND khi universityId không tồn tại và 409 CONFLICT khi trường đang tạm ngừng", async () => {
    const inactiveUniId = "0193b000-0000-7000-8000-000000000199";
    const { deps } = makeFakeDeps({
      universities: [
        { id: DUT_ID, code: "DUT", name: "Trường ĐH Bách khoa - ĐHĐN", isActive: true },
        { id: inactiveUniId, code: "OLD", name: "Trường tạm ngừng", isActive: false },
      ],
    });
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(deps),
    );

    const response = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({
          domain: "new.udn.vn",
          universityId: "0193b000-0000-7000-8000-999999999999",
          accountType: "STUDENT",
          provider: "GOOGLE",
        }),
      }),
    );

    expect(response.status).toBe(404);
    expect((await readError(response)).errorCode).toBe("NOT_FOUND");

    const inactiveRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({
          domain: "old.udn.vn",
          universityId: inactiveUniId,
          accountType: "STUDENT",
          provider: "GOOGLE",
        }),
      }),
    );
    expect(inactiveRes.status).toBe(409);
    expect((await readError(inactiveRes)).errorCode).toBe("CONFLICT");
  });

  it("chặn truyền tenantId khi provider = GOOGLE hoặc truyền trường lạ trong POST", async () => {
    const { deps } = makeFakeDeps();
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(deps),
    );

    const googleTenantRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({
          domain: "vku.udn.vn",
          universityId: VKU_ID,
          accountType: "STUDENT",
          provider: "GOOGLE",
          tenantId: "11111111-2222-3333-4444-555555555555",
        }),
      }),
    );
    expect(googleTenantRes.status).toBe(400);
    expect((await readError(googleTenantRes)).errorCode).toBe("VALIDATION_ERROR");

    const extraFieldRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({
          domain: "vku.udn.vn",
          universityId: VKU_ID,
          accountType: "STUDENT",
          provider: "GOOGLE",
          isActive: false,
        }),
      }),
    );
    expect(extraFieldRes.status).toBe(400);
    expect((await readError(extraFieldRes)).errorCode).toBe("VALIDATION_ERROR");
  });

  it("trả 409 DOMAIN_EXISTS cả khi trùng trước và khi tranh chấp P2002 song song", async () => {
    const existingDomain: FakeDomainRecord = {
      id: DOMAIN_ID,
      domain: "vku.udn.vn",
      universityId: VKU_ID,
      accountType: "STUDENT",
      provider: "GOOGLE",
      tenantId: null,
      isActive: true,
      updatedById: null,
      updatedAt: NOW,
      university: { id: VKU_ID, code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn", isActive: true },
    };
    const { deps } = makeFakeDeps({ domains: [existingDomain] });
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(deps),
    );

    const dupRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({
          domain: "VKU.UDN.VN",
          universityId: VKU_ID,
          accountType: "STUDENT",
          provider: "GOOGLE",
        }),
      }),
    );
    expect(dupRes.status).toBe(409);
    expect((await readError(dupRes)).errorCode).toBe("DOMAIN_EXISTS");

    const race = makeFakeDeps({ simulateUniqueViolation: true });
    const raceCreate = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(race.deps),
    );
    const raceRes = await raceCreate(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: adminHeaders(true),
        body: JSON.stringify({
          domain: "sv2.dut.udn.vn",
          universityId: DUT_ID,
          accountType: "STUDENT",
          provider: "MICROSOFT",
        }),
      }),
    );
    expect(raceRes.status).toBe(409);
    expect((await readError(raceRes)).errorCode).toBe("DOMAIN_EXISTS");
  });
});

describe("PATCH /api/v1/admin/email-domains/{domainId} (API-122)", () => {
  function seedDomain(overrides: Partial<FakeDomainRecord> = {}): FakeDomainRecord {
    return {
      id: DOMAIN_ID,
      domain: "sv1.dut.udn.vn",
      universityId: DUT_ID,
      accountType: "STUDENT",
      provider: "MICROSOFT",
      tenantId: "old-tenant",
      isActive: true,
      updatedById: null,
      updatedAt: new Date("2026-12-09T00:00:00.000Z"),
      university: { id: DUT_ID, code: "DUT", name: "Trường ĐH Bách khoa - ĐHĐN", isActive: true },
      ...overrides,
    };
  }

  it("cập nhật cấu hình/vô hiệu hóa tên miền và ghi audit EMAIL_DOMAIN_DEACTIVATED", async () => {
    const { deps, audits } = makeFakeDeps({ domains: [seedDomain()] });
    const patch = apiRoute(
      updateAdminEmailDomainEndpoint,
      createUpdateAdminEmailDomainHandler(deps),
    );

    const response = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${DOMAIN_ID}`, {
        method: "PATCH",
        headers: {
          ...adminHeaders(true),
          "x-correlation-id": "corr-t027-patch-01",
        },
        body: JSON.stringify({
          isActive: false,
          tenantId: null,
        }),
      }),
      { params: Promise.resolve({ domainId: DOMAIN_ID }) },
    );
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      id: DOMAIN_ID,
      isActive: false,
      tenantId: null,
      updatedById: ADMIN_ID,
      updatedAt: NOW.toISOString(),
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: ADMIN_ID,
      actorRole: "ADMIN",
      action: "EMAIL_DOMAIN_DEACTIVATED",
      targetType: "EMAIL_DOMAIN",
      targetId: DOMAIN_ID,
      correlationId: "corr-t027-patch-01",
      beforeData: {
        universityId: DUT_ID,
        domain: "sv1.dut.udn.vn",
        accountType: "STUDENT",
        provider: "MICROSOFT",
        tenantId: "old-tenant",
        isActive: true,
      },
      afterData: {
        universityId: DUT_ID,
        domain: "sv1.dut.udn.vn",
        accountType: "STUDENT",
        provider: "MICROSOFT",
        tenantId: null,
        isActive: false,
      },
    });
  });

  it("trả 400 VALIDATION_ERROR khi thân PATCH rỗng hoặc domainId không phải UUID", async () => {
    const { deps } = makeFakeDeps({ domains: [seedDomain()] });
    const patch = apiRoute(
      updateAdminEmailDomainEndpoint,
      createUpdateAdminEmailDomainHandler(deps),
    );

    const emptyRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${DOMAIN_ID}`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ domainId: DOMAIN_ID }) },
    );
    expect(emptyRes.status).toBe(400);
    expect((await readError(emptyRes)).errorCode).toBe("VALIDATION_ERROR");

    const badIdRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/not-a-uuid`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ domainId: "not-a-uuid" }) },
    );
    expect(badIdRes.status).toBe(400);
    expect((await readError(badIdRes)).errorCode).toBe("VALIDATION_ERROR");
  });

  it("trả 404 NOT_FOUND khi domainId không tồn tại", async () => {
    const { deps } = makeFakeDeps({ domains: [] });
    const patch = apiRoute(
      updateAdminEmailDomainEndpoint,
      createUpdateAdminEmailDomainHandler(deps),
    );

    const response = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${DOMAIN_ID}`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ domainId: DOMAIN_ID }) },
    );
    expect(response.status).toBe(404);
    expect((await readError(response)).errorCode).toBe("NOT_FOUND");
  });

  it("tự xóa tenantId khi chuyển sang GOOGLE, chặn gán tenantId cho GOOGLE, chặn trường bất biến và bỏ qua ghi audit khi dữ liệu không đổi", async () => {
    const initialUpdatedAt = new Date("2026-12-09T00:00:00.000Z");
    const { deps, audits } = makeFakeDeps({
      domains: [seedDomain({ updatedAt: initialUpdatedAt })],
    });
    const patch = apiRoute(
      updateAdminEmailDomainEndpoint,
      createUpdateAdminEmailDomainHandler(deps),
    );

    // 1. Gửi dữ liệu trùng hệt trạng thái hiện tại -> 200 idempotent, không đổi updatedAt và không ghi audit thừa
    const noopRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${DOMAIN_ID}`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify({ isActive: true, provider: "MICROSOFT" }),
      }),
      { params: Promise.resolve({ domainId: DOMAIN_ID }) },
    );
    expect(noopRes.status).toBe(200);
    expect(((await noopRes.json()) as { updatedAt: string }).updatedAt).toBe(
      initialUpdatedAt.toISOString(),
    );
    expect(audits).toHaveLength(0);

    // 2. Cố sửa cột bất biến domain trong PATCH -> 400 VALIDATION_ERROR
    const immutableRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${DOMAIN_ID}`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify({ domain: "other.dut.udn.vn", isActive: true }),
      }),
      { params: Promise.resolve({ domainId: DOMAIN_ID }) },
    );
    expect(immutableRes.status).toBe(400);
    expect((await readError(immutableRes)).errorCode).toBe("VALIDATION_ERROR");

    // 3. Chuyển provider từ MICROSOFT sang GOOGLE mà không truyền tenantId -> tự xóa tenantId về null
    const switchToGoogleRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${DOMAIN_ID}`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify({ provider: "GOOGLE" }),
      }),
      { params: Promise.resolve({ domainId: DOMAIN_ID }) },
    );
    expect(switchToGoogleRes.status).toBe(200);
    expect((await switchToGoogleRes.json()) as Record<string, unknown>).toMatchObject({
      provider: "GOOGLE",
      tenantId: null,
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.afterData).toMatchObject({ provider: "GOOGLE", tenantId: null });

    // 4. Đang là GOOGLE mà truyền tenantId khác null -> 400 VALIDATION_ERROR
    const googleWithTenantRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${DOMAIN_ID}`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify({ tenantId: "11111111-2222-3333-4444-555555555555" }),
      }),
      { params: Promise.resolve({ domainId: DOMAIN_ID }) },
    );
    expect(googleWithTenantRes.status).toBe(400);
    expect((await readError(googleWithTenantRes)).errorCode).toBe("VALIDATION_ERROR");
  });

  it("PATCH chặn bật lại isActive = true cho tên miền thuộc trường đang tạm ngừng (409 CONFLICT) nhưng vẫn cho phép tắt", async () => {
    const { deps, audits } = makeFakeDeps({
      domains: [
        {
          id: DOMAIN_ID,
          domain: "old.udn.vn",
          universityId: DUT_ID,
          accountType: "STUDENT",
          provider: "GOOGLE",
          tenantId: null,
          isActive: false,
          updatedById: null,
          updatedAt: NOW,
          university: {
            id: DUT_ID,
            code: "OLD",
            name: "Trường đang tạm ngừng",
            isActive: false,
          },
        },
      ],
    });
    const patch = apiRoute(
      updateAdminEmailDomainEndpoint,
      createUpdateAdminEmailDomainHandler(deps),
    );

    const reactivateRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${DOMAIN_ID}`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify({ isActive: true }),
      }),
      { params: Promise.resolve({ domainId: DOMAIN_ID }) },
    );
    expect(reactivateRes.status).toBe(409);
    expect((await readError(reactivateRes)).errorCode).toBe("CONFLICT");
    expect(audits).toHaveLength(0);

    const keepInactiveRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${DOMAIN_ID}`, {
        method: "PATCH",
        headers: adminHeaders(true),
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ domainId: DOMAIN_ID }) },
    );
    expect(keepInactiveRes.status).toBe(200);
  });
});
