// Test tích hợp T-028 trên PostgreSQL thật: API-127, API-128 và bộ ghi audit của API-121/122.
import type { ErrorBody } from "@ud-nexus/core";
import { appendAuditLog, type PrismaClient } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createCreateAdminEmailDomainHandler,
  createUpdateAdminEmailDomainHandler,
} from "@/lib/admin/email-domains/handlers";
import {
  createAdminEmailDomainEndpoint,
  updateAdminEmailDomainEndpoint,
} from "@/lib/admin/email-domains/endpoints";
import {
  recordEmailDomainAudit,
  type AdminEmailDomainDeps,
  type EmailDomainAuditRecorder,
} from "@/lib/admin/email-domains/deps";
import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { defaultAdminAuditLogDeps, type AdminAuditLogDeps } from "./deps";
import { listAdminAuditLogsEndpoint, verifyAdminAuditLogIntegrityEndpoint } from "./endpoints";
import {
  createListAdminAuditLogsHandler,
  createVerifyAdminAuditLogIntegrityHandler,
} from "./handlers";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-16T02:00:00.000Z");
const UUID_CORRELATION = "0193B000-0000-7000-8000-0000000000AA";

let db: IsolatedTestDatabase;
let prisma: PrismaClient;
let dutId: string;
let adminId: string;
let adminCookie: string;
let adminCsrf: string;
let staffCookie: string;

interface AuditItem {
  id: string;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  beforeData: unknown;
  afterData: unknown;
  correlationId: string | null;
  createdAt: string;
  prevHash: string;
  rowHash: string;
}

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t028_api");
  prisma = db.prisma;
}, 120_000);

beforeEach(async () => {
  await db.reset();
  const dut = await prisma.university.create({
    data: { code: "DUT", name: "Trường Đại học Bách khoa - ĐHĐN", isActive: true },
  });
  dutId = dut.id;
  const admin = await prisma.user.create({
    data: {
      email: "admin@udn.vn",
      fullName: "Quản trị viên ĐHĐN",
      authProvider: "GOOGLE",
      providerSubject: "sub-admin",
      systemRole: "ADMIN",
      verificationStatus: "MANUALLY_VERIFIED",
    },
  });
  adminId = admin.id;
  const adminSession = await createSession(prisma, {
    userId: admin.id,
    systemRole: admin.systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  adminCookie = `${SESSION_COOKIE}=${adminSession.token}`;
  adminCsrf = deriveCsrfToken(adminSession.token);
  const staff = await prisma.user.create({
    data: {
      email: "staff@dut.udn.vn",
      fullName: "Giảng viên DUT",
      authProvider: "GOOGLE",
      providerSubject: "sub-staff",
      systemRole: "STAFF",
      verificationStatus: "MANUALLY_VERIFIED",
    },
  });
  const staffSession = await createSession(prisma, {
    userId: staff.id,
    systemRole: staff.systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  staffCookie = `${SESSION_COOKIE}=${staffSession.token}`;
});

afterAll(async () => {
  await db?.drop();
});

function emailDomainDeps(recordAudit: EmailDomainAuditRecorder = recordEmailDomainAudit) {
  return { prisma: () => prisma, now: () => NOW, recordAudit } satisfies AdminEmailDomainDeps;
}

const auditDeps: AdminAuditLogDeps = {
  ...defaultAdminAuditLogDeps,
  prisma: () => prisma,
  now: () => NOW,
};

function createDomain(
  domain: string,
  headers: Record<string, string> = {},
  deps = emailDomainDeps(),
) {
  const create = apiRoute(
    createAdminEmailDomainEndpoint,
    createCreateAdminEmailDomainHandler(deps),
  );
  return create(
    new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
      method: "POST",
      headers: {
        cookie: adminCookie,
        [CSRF_HEADER]: adminCsrf,
        "content-type": "application/json",
        ...headers,
      },
      body: JSON.stringify({
        domain,
        universityId: dutId,
        accountType: "STUDENT",
        provider: "GOOGLE",
      }),
    }),
  );
}

function patchDomain(domainId: string, body: unknown, deps = emailDomainDeps()) {
  const patch = apiRoute(updateAdminEmailDomainEndpoint, createUpdateAdminEmailDomainHandler(deps));
  return patch(
    new Request(`${ORIGIN}/api/v1/admin/email-domains/${domainId}`, {
      method: "PATCH",
      headers: {
        cookie: adminCookie,
        [CSRF_HEADER]: adminCsrf,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ domainId }) },
  );
}

async function listAudit(search = "", cookie = adminCookie) {
  const list = apiRoute(listAdminAuditLogsEndpoint, createListAdminAuditLogsHandler(auditDeps));
  return list(new Request(`${ORIGIN}/api/v1/admin/audit-logs${search}`, { headers: { cookie } }));
}

async function verifyAudit(search = "", cookie = adminCookie) {
  const verify = apiRoute(
    verifyAdminAuditLogIntegrityEndpoint,
    createVerifyAdminAuditLogIntegrityHandler(auditDeps),
  );
  return verify(
    new Request(`${ORIGIN}/api/v1/admin/audit-logs/integrity${search}`, { headers: { cookie } }),
  );
}

describe("recordAudit của T-027 ghi vào chuỗi băm thật (T-028)", () => {
  it("ghi audit tối thiểu hóa cho tạo/sửa/vô hiệu hóa tên miền, chuẩn hóa correlation id UUID", async () => {
    const created = await createDomain("vku.udn.vn", { "x-correlation-id": UUID_CORRELATION });
    expect(created.status).toBe(201);
    const { id: domainId } = (await created.json()) as { id: string };
    expect(
      (await createDomain("sv1.dut.udn.vn", { "x-correlation-id": "req-not-a-uuid" })).status,
    ).toBe(201);
    expect((await patchDomain(domainId, { accountType: "STAFF" })).status).toBe(200);
    expect((await patchDomain(domainId, { isActive: false })).status).toBe(200);
    // PATCH không đổi gì thì không ghi audit.
    expect((await patchDomain(domainId, { isActive: false })).status).toBe(200);

    const rows = await prisma.auditLog.findMany({ orderBy: { id: "asc" } });
    expect(rows.map((r) => r.action)).toEqual([
      "EMAIL_DOMAIN_CREATED",
      "EMAIL_DOMAIN_CREATED",
      "EMAIL_DOMAIN_UPDATED",
      "EMAIL_DOMAIN_DEACTIVATED",
    ]);
    expect(rows[0]).toMatchObject({
      actorId: adminId,
      actorRole: "ADMIN",
      targetType: "EMAIL_DOMAIN",
      targetId: domainId,
      correlationId: UUID_CORRELATION.toLowerCase(),
      beforeData: null,
      ipAddress: null,
      afterData: {
        universityId: dutId,
        domain: "vku.udn.vn",
        accountType: "STUDENT",
        provider: "GOOGLE",
        tenantId: null,
        isActive: true,
      },
    });
    expect(rows[1]!.correlationId).toBeNull();
    expect(rows[3]!.beforeData).toMatchObject({ accountType: "STAFF", isActive: true });
    expect(rows[3]!.afterData).toMatchObject({ accountType: "STAFF", isActive: false });
    // QT12: không ghi email, tên, token hay dữ liệu phiên của người thực hiện.
    const serialized = JSON.stringify(rows.map((r) => [r.beforeData, r.afterData, r.reason]));
    expect(serialized).not.toMatch(/admin@udn\.vn|Quản trị viên|token|csrf/i);

    expect(rows[0]!.prevHash).toBe("0".repeat(64));
    for (let i = 1; i < rows.length; i++) expect(rows[i]!.prevHash).toBe(rows[i - 1]!.rowHash);
  });

  it("lỗi ghi audit rollback thay đổi tên miền; lỗi nghiệp vụ không để lại audit rời", async () => {
    const failingAudit: EmailDomainAuditRecorder = async (tx) => {
      // Vi phạm ck_audit_identity_reason ngay trong PostgreSQL, không giả lập bằng throw.
      await appendAuditLog(tx, { action: "IDENTITY_VIEWED", reason: null });
    };
    const failed = await createDomain("rollback.udn.vn", {}, emailDomainDeps(failingAudit));
    expect(failed.status).toBe(500);
    expect(await prisma.emailDomain.count({ where: { domain: "rollback.udn.vn" } })).toBe(0);
    expect(await prisma.auditLog.count()).toBe(0);

    const created = await createDomain("keep.udn.vn");
    const { id: domainId } = (await created.json()) as { id: string };
    const failedPatch = await patchDomain(
      domainId,
      { isActive: false },
      emailDomainDeps(failingAudit),
    );
    expect(failedPatch.status).toBe(500);
    expect((await prisma.emailDomain.findUniqueOrThrow({ where: { id: domainId } })).isActive).toBe(
      true,
    );

    const duplicate = await createDomain("keep.udn.vn");
    expect(duplicate.status).toBe(409);
    expect(((await duplicate.json()) as ErrorBody).errorCode).toBe("DOMAIN_EXISTS");
    expect(await prisma.auditLog.count()).toBe(1);
    expect(((await (await verifyAudit()).json()) as { valid: boolean }).valid).toBe(true);
  });
});

describe("API-127 GET /api/v1/admin/audit-logs trên PostgreSQL thật", () => {
  it("chỉ Admin xem được; lọc theo actorId/action/targetType/khoảng thời gian và phân trang mới nhất trước", async () => {
    const forbidden = await listAudit("", staffCookie);
    expect(forbidden.status).toBe(403);
    expect(((await forbidden.json()) as ErrorBody).errorCode).toBe("FORBIDDEN");

    const created = await createDomain("vku.udn.vn");
    const { id: domainId } = (await created.json()) as { id: string };
    await createDomain("sv1.dut.udn.vn");
    await patchDomain(domainId, { isActive: false });
    await prisma.$transaction((tx) =>
      appendAuditLog(tx, {
        action: "SYSTEM_CHECK",
        targetType: "SYSTEM",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      }),
    );

    const page1 = await listAudit("?page=1&size=2");
    expect(page1.status).toBe(200);
    const body1 = (await page1.json()) as { data: AuditItem[]; meta: unknown };
    expect(body1.meta).toEqual({ page: 1, size: 2, total: 4, totalPages: 2 });
    expect(body1.data.map((r) => r.action)).toEqual(["SYSTEM_CHECK", "EMAIL_DOMAIN_DEACTIVATED"]);
    expect(BigInt(body1.data[0]!.id)).toBeGreaterThan(BigInt(body1.data[1]!.id));

    const byActor = (await (
      await listAudit(`?actorId=${adminId}&action=EMAIL_DOMAIN_CREATED&targetType=EMAIL_DOMAIN`)
    ).json()) as { data: AuditItem[]; meta: { total: number } };
    expect(byActor.meta.total).toBe(2);
    expect(byActor.data.every((r) => r.actorId === adminId && r.prevHash.length === 64)).toBe(true);

    const byRange = (await (
      await listAudit("?from=2025-12-31T00:00:00Z&to=2026-01-02T00:00:00%2B07:00")
    ).json()) as { data: AuditItem[] };
    expect(byRange.data.map((r) => r.action)).toEqual(["SYSTEM_CHECK"]);
    expect(byRange.data[0]!.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });
});

describe("API-128 GET /api/v1/admin/audit-logs/integrity trên PostgreSQL thật", () => {
  it("chuỗi hợp lệ trả valid; hỏng có kiểm soát trả firstBrokenId; UPDATE thường bị trigger chặn", async () => {
    expect((await verifyAudit("", staffCookie)).status).toBe(403);
    expect(await (await verifyAudit()).json()).toEqual({
      valid: true,
      checkedCount: 0,
      firstBrokenId: null,
    });

    for (const domain of ["a.udn.vn", "b.udn.vn", "c.udn.vn"]) await createDomain(domain);
    const rows = await prisma.auditLog.findMany({ orderBy: { id: "asc" } });
    expect(await (await verifyAudit()).json()).toEqual({
      valid: true,
      checkedCount: 3,
      firstBrokenId: null,
    });

    await expect(
      prisma.auditLog.update({ where: { id: rows[1]!.id }, data: { action: "TAMPERED" } }),
    ).rejects.toThrow(/append-only/);

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_no_update_delete`;
      await tx.auditLog.update({
        where: { id: rows[1]!.id },
        data: { afterData: { domain: "evil.example.com" } },
      });
      await tx.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_no_update_delete`;
    });
    expect(await (await verifyAudit()).json()).toEqual({
      valid: false,
      checkedCount: 2,
      firstBrokenId: rows[1]!.id.toString(),
    });

    const future = encodeURIComponent("2099-01-01T00:00:00+07:00");
    expect(await (await verifyAudit(`?from=${future}`)).json()).toEqual({
      valid: true,
      checkedCount: 0,
      firstBrokenId: null,
    });

    const inverted = await verifyAudit("?from=2026-12-16T00:00:00Z&to=2026-12-15T00:00:00Z");
    expect(inverted.status).toBe(400);
    expect(((await inverted.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");
  });
});
