import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import { verifyAuditLogIntegrity } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { defaultAdminUserDeps, recordAdminUserVerificationAudit, type AdminUserDeps } from "./deps";
import { listAdminUsersVerificationEndpoint, verifyAdminUserEndpoint } from "./endpoints";
import { createListAdminUsersVerificationHandler, createVerifyAdminUserHandler } from "./handlers";

const NOW = new Date("2026-12-18T09:00:00.000Z");
const ORIGIN = "http://localhost:3000";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let admin: { id: string; systemRole: string };
let adminHeaders: HeadersInit;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t026admin");
  factories = createTestFactories(db.prisma);
}, 120_000);

beforeEach(async () => {
  await db.reset();
  admin = await factories.user({ systemRole: "ADMIN", verificationStatus: "MANUALLY_VERIFIED" });
  adminHeaders = await headersFor(admin);
});

afterAll(async () => {
  await db?.drop();
});

async function headersFor(user: { id: string; systemRole: string }): Promise<HeadersInit> {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t026-admin",
    now: NOW,
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
}

function routes(overrides: Partial<AdminUserDeps> = {}) {
  const deps: AdminUserDeps = {
    ...defaultAdminUserDeps,
    prisma: () => db.prisma,
    now: () => NOW,
    recordAudit: recordAdminUserVerificationAudit,
    ...overrides,
  };
  return {
    list: apiRoute(
      listAdminUsersVerificationEndpoint,
      createListAdminUsersVerificationHandler(deps),
    ),
    verify: apiRoute(verifyAdminUserEndpoint, createVerifyAdminUserHandler(deps)),
  };
}

async function student(
  options: {
    readonly consent?: boolean;
    readonly verificationStatus?: "UNVERIFIED" | "DOMAIN_VERIFIED" | "MANUALLY_VERIFIED";
    readonly accountStatus?: "ACTIVE" | "SUSPENDED";
    readonly withIdentity?: boolean;
  } = {},
) {
  const university = await factories.university({ isActive: true });
  const user = await factories.user({
    systemRole: "STUDENT",
    universityId: options.withIdentity === false ? null : university.id,
    studentCode: options.withIdentity === false ? null : "102240001",
    verificationStatus: options.verificationStatus ?? "UNVERIFIED",
    accountStatus: options.accountStatus ?? "ACTIVE",
  });
  if (options.consent !== false) {
    await db.prisma.consentRecord.createMany({
      data: ["CORE_PROCESSING", "STUDENT_CODE"].map((purpose) => ({
        userId: user.id,
        purpose,
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: NOW,
      })),
    });
  }
  return { university, user };
}

function verifyRequest(userId: string, body: unknown, headers: HeadersInit = adminHeaders) {
  return new Request(`${ORIGIN}/api/v1/admin/users/${userId}/verification`, {
    method: "PATCH",
    headers,
    body: JSON.stringify(body),
  });
}

describe("PostgreSQL integration — API-120 Admin verification", () => {
  it("lists only consented, non-anonymized student records with filters and pagination", async () => {
    const eligible = await student();
    const noConsent = await student({ consent: false });
    const alreadyDomainVerified = await student({ verificationStatus: "DOMAIN_VERIFIED" });
    const { list } = routes();
    const response = await list(
      new Request(
        `${ORIGIN}/api/v1/admin/users?verificationStatus=UNVERIFIED&universityId=${eligible.university.id}&keyword=102240001&page=1&size=1`,
        { headers: adminHeaders },
      ),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: [{ id: eligible.user.id, studentCode: "102240001", verificationStatus: "UNVERIFIED" }],
      meta: { page: 1, size: 1, total: 1, totalPages: 1 },
    });
    expect(noConsent.user.id).not.toBe(eligible.user.id);
    expect(alreadyDomainVerified.user.id).not.toBe(eligible.user.id);
  });

  it("verifies a declared active student, preserves role and appends a minimal audit", async () => {
    const { user } = await student();
    const response = await routes().verify(verifyRequest(user.id, { decision: "VERIFY" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      userId: user.id,
      decision: "VERIFY",
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: admin.id,
      verifiedAt: NOW.toISOString(),
    });
    const stored = await db.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored).toMatchObject({
      systemRole: "STUDENT",
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: admin.id,
      verifiedAt: NOW,
    });
    const audit = await db.prisma.auditLog.findFirstOrThrow({ where: { targetId: user.id } });
    expect(audit).toMatchObject({ action: "STUDENT_VERIFIED", targetType: "USER", reason: null });
    expect(audit.beforeData).toMatchObject({ verificationStatus: "UNVERIFIED" });
    expect(audit.afterData).toMatchObject({
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: admin.id,
    });
    expect(JSON.stringify(audit)).not.toMatch(/102240001|@udn\.test/);
    expect(await verifyAuditLogIntegrity(db.prisma)).toMatchObject({ valid: true });
  });

  it("rejects without changing the identity and keeps the reason in the audit only", async () => {
    const { user } = await student({ accountStatus: "SUSPENDED" });
    const response = await routes().verify(
      verifyRequest(user.id, {
        decision: "REJECT",
        reason: "MSSV không khớp hồ sơ trường",
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verificationStatus: "UNVERIFIED",
      reason: "MSSV không khớp hồ sơ trường",
    });
    const stored = await db.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored).toMatchObject({
      systemRole: "STUDENT",
      verificationStatus: "UNVERIFIED",
      studentCode: "102240001",
    });
    const audit = await db.prisma.auditLog.findFirstOrThrow({ where: { targetId: user.id } });
    expect(audit).toMatchObject({
      action: "STUDENT_VERIFICATION_REJECTED",
      reason: "MSSV không khớp hồ sơ trường",
    });
    expect(JSON.stringify(audit)).not.toMatch(/102240001|@udn\.test/);
  });

  it("serializes concurrent Admin decisions and creates only the winning audit", async () => {
    const { user } = await student();
    const secondAdmin = await factories.user({
      systemRole: "ADMIN",
      verificationStatus: "MANUALLY_VERIFIED",
    });
    const secondHeaders = await headersFor(secondAdmin);
    const review = routes().verify;
    const [first, second] = await Promise.all([
      review(verifyRequest(user.id, { decision: "VERIFY" })),
      review(
        verifyRequest(
          user.id,
          { decision: "REJECT", reason: "Không đủ bằng chứng" },
          secondHeaders,
        ),
      ),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    expect(
      await db.prisma.auditLog.count({ where: { targetId: user.id, targetType: "USER" } }),
    ).toBe(1);
    expect(await db.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      systemRole: "STUDENT",
      verificationStatus: first.status === 200 ? "MANUALLY_VERIFIED" : "UNVERIFIED",
    });
  });

  it("rolls back the identity update when audit writing fails", async () => {
    const { user } = await student();
    const failing = routes({
      recordAudit: () => Promise.reject(new Error("audit failure")),
    }).verify;
    const response = await failing(verifyRequest(user.id, { decision: "VERIFY" }));
    expect(response.status).toBe(500);
    expect(await db.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({
      verificationStatus: "UNVERIFIED",
      verifiedById: null,
      verifiedAt: null,
    });
    expect(await db.prisma.auditLog.count({ where: { targetId: user.id } })).toBe(0);
  });
});
