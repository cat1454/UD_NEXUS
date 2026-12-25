// Test tích hợp T-027 trên PostgreSQL thật: API-15, API-121, API-122 (A02, QT1, QT12, ADR-15).
import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { completeOidcLogin } from "@/lib/auth/oidc-login";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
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

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-10T02:00:00.000Z");

let db: TestDatabase;
let prisma: PrismaClient;
let dutId: string;
let vkuId: string;
let inactiveUniId: string;
let adminId: string;
let adminCookie: string;
let adminCsrf: string;
let staffCookie: string;
let staffCsrf: string;
let studentCookie: string;
let studentCsrf: string;
const audits: EmailDomainAuditEntry[] = [];

beforeAll(async () => {
  db = await createTestDatabase("it_t027");
  prisma = db.prisma;

  const dut = await prisma.university.create({
    data: { code: "DUT", name: "Trường Đại học Bách khoa - ĐHĐN", isActive: true },
  });
  const vku = await prisma.university.create({
    data: { code: "VKU", name: "Trường Đại học CNTT&TT Việt - Hàn", isActive: true },
  });
  const inactiveUni = await prisma.university.create({
    data: { code: "INACTIVE_UNI", name: "Đơn vị tạm dừng", isActive: false },
  });
  dutId = dut.id;
  vkuId = vku.id;
  inactiveUniId = inactiveUni.id;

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
  staffCsrf = deriveCsrfToken(staffSession.token);

  const student = await prisma.user.create({
    data: {
      email: "student@gmail.com",
      fullName: "Sinh viên thử nghiệm",
      authProvider: "GOOGLE",
      providerSubject: "sub-student",
      systemRole: "STUDENT",
      verificationStatus: "UNVERIFIED",
    },
  });
  const studentSession = await createSession(prisma, {
    userId: student.id,
    systemRole: student.systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  studentCookie = `${SESSION_COOKIE}=${studentSession.token}`;
  studentCsrf = deriveCsrfToken(studentSession.token);
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

function makeDeps(overrideAudit?: AdminEmailDomainDeps["recordAudit"]): AdminEmailDomainDeps {
  return {
    prisma: () => prisma,
    now: () => NOW,
    recordAudit:
      overrideAudit ??
      ((_tx, entry) => {
        audits.push(entry);
      }),
  };
}

function authHeaders(cookie: string, csrf?: string): HeadersInit {
  return {
    cookie,
    ...(csrf === undefined ? {} : { [CSRF_HEADER]: csrf }),
    "content-type": "application/json",
  };
}

describe("API-15 GET /api/v1/universities", () => {
  it("chỉ trả trường đang kích hoạt, sắp theo mã trường tăng dần", async () => {
    const getUniversities = apiRoute(
      listUniversitiesEndpoint,
      createListUniversitiesHandler({ prisma: () => prisma }),
    );

    const response = await getUniversities(new Request(`${ORIGIN}/api/v1/universities`));
    const items = (await response.json()) as { id: string; code: string; name: string }[];

    expect(response.status).toBe(200);
    expect(items).toEqual([
      { id: dutId, code: "DUT", name: "Trường Đại học Bách khoa - ĐHĐN" },
      { id: vkuId, code: "VKU", name: "Trường Đại học CNTT&TT Việt - Hàn" },
    ]);
  });
});

describe("API-121 & API-122 quản trị tên miền trên PostgreSQL thật (A02, QT1, QT12, ADR-15)", () => {
  let vkuDomainId: string;
  let dutStudentDomainId: string;

  it("chặn STUDENT và STAFF gọi API quản trị tên miền với 403 FORBIDDEN", async () => {
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(makeDeps()),
    );

    for (const [cookie, csrf] of [
      [studentCookie, studentCsrf],
      [staffCookie, staffCsrf],
    ] as const) {
      const res = await create(
        new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
          method: "POST",
          headers: authHeaders(cookie, csrf),
          body: JSON.stringify({
            domain: "unauthorized.udn.vn",
            universityId: dutId,
            accountType: "STUDENT",
            provider: "GOOGLE",
          }),
        }),
      );
      expect(res.status).toBe(403);
      expect(((await res.json()) as ErrorBody).errorCode).toBe("FORBIDDEN");
    }
  });

  it("thêm tên miền GOOGLE và MICROSOFT (kèm tenant_id dự phòng), chặn trùng 409 DOMAIN_EXISTS", async () => {
    audits.length = 0;
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(makeDeps()),
    );

    const vkuRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: authHeaders(adminCookie, adminCsrf),
        body: JSON.stringify({
          domain: "@VKU.UDN.VN",
          universityId: vkuId,
          accountType: "STUDENT",
          provider: "GOOGLE",
        }),
      }),
    );
    expect(vkuRes.status).toBe(201);
    const vkuBody = (await vkuRes.json()) as {
      id: string;
      domain: string;
      tenantId: string | null;
    };
    expect(vkuBody.domain).toBe("vku.udn.vn");
    expect(vkuBody.tenantId).toBeNull();
    vkuDomainId = vkuBody.id;

    const dutStudentRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: authHeaders(adminCookie, adminCsrf),
        body: JSON.stringify({
          domain: "sv1.dut.udn.vn",
          universityId: dutId,
          accountType: "STUDENT",
          provider: "MICROSOFT",
          tenantId: "11111111-2222-3333-4444-555555555555",
        }),
      }),
    );
    expect(dutStudentRes.status).toBe(201);
    const dutStudentBody = (await dutStudentRes.json()) as {
      id: string;
      tenantId: string | null;
      updatedById: string | null;
    };
    expect(dutStudentBody.tenantId).toBe("11111111-2222-3333-4444-555555555555");
    expect(dutStudentBody.updatedById).toBe(adminId);
    dutStudentDomainId = dutStudentBody.id;

    const dutStaffRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: authHeaders(adminCookie, adminCsrf),
        body: JSON.stringify({
          domain: "dut.udn.vn",
          universityId: dutId,
          accountType: "STAFF",
          provider: "MICROSOFT",
        }),
      }),
    );
    expect(dutStaffRes.status).toBe(201);

    // Trùng tên miền khác hoa/thường vẫn trả 409 DOMAIN_EXISTS
    const dupRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: authHeaders(adminCookie, adminCsrf),
        body: JSON.stringify({
          domain: "SV1.DUT.UDN.VN",
          universityId: dutId,
          accountType: "STUDENT",
          provider: "MICROSOFT",
        }),
      }),
    );
    expect(dupRes.status).toBe(409);
    expect(((await dupRes.json()) as ErrorBody).errorCode).toBe("DOMAIN_EXISTS");

    // Trường tạm ngừng không nhận tên miền mới (409 CONFLICT)
    const inactiveUniRes = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: authHeaders(adminCookie, adminCsrf),
        body: JSON.stringify({
          domain: "inactive.udn.vn",
          universityId: inactiveUniId,
          accountType: "STUDENT",
          provider: "GOOGLE",
        }),
      }),
    );
    expect(inactiveUniRes.status).toBe(409);
    expect(((await inactiveUniRes.json()) as ErrorBody).errorCode).toBe("CONFLICT");

    expect(audits.map((a) => a.action)).toEqual([
      "EMAIL_DOMAIN_CREATED",
      "EMAIL_DOMAIN_CREATED",
      "EMAIL_DOMAIN_CREATED",
    ]);
  });

  it("API-121 GET hỗ trợ phân trang và lọc theo trường, loại tài khoản, provider, isActive, keyword", async () => {
    const list = apiRoute(
      listAdminEmailDomainsEndpoint,
      createListAdminEmailDomainsHandler(makeDeps()),
    );

    const allRes = await list(
      new Request(`${ORIGIN}/api/v1/admin/email-domains?page=1&size=2`, {
        headers: authHeaders(adminCookie),
      }),
    );
    expect(allRes.status).toBe(200);
    const allBody = (await allRes.json()) as {
      data: { domain: string; university: { code: string } }[];
      meta: { page: number; size: number; total: number; totalPages: number };
    };
    expect(allBody.meta).toEqual({ page: 1, size: 2, total: 3, totalPages: 2 });
    expect(allBody.data.map((d) => d.domain)).toEqual(["dut.udn.vn", "sv1.dut.udn.vn"]);

    const msStudentRes = await list(
      new Request(
        `${ORIGIN}/api/v1/admin/email-domains?provider=MICROSOFT&accountType=STUDENT&isActive=true&keyword=sv1`,
        { headers: authHeaders(adminCookie) },
      ),
    );
    const msStudentBody = (await msStudentRes.json()) as {
      data: { id: string; domain: string }[];
      meta: { total: number };
    };
    expect(msStudentBody.meta.total).toBe(1);
    expect(msStudentBody.data[0]?.id).toBe(dutStudentDomainId);
  });

  it("tên miền đang kích hoạt phối hợp đúng với Google OIDC và OTP email trường (QT1, ADR-15)", async () => {
    // 1. Tên miền GOOGLE đang bật -> Google OIDC cấp DOMAIN_VERIFIED tự động
    const oidcVku = await completeOidcLogin(
      prisma,
      {
        subject: "oidc-vku-1",
        email: "sv.vku@vku.udn.vn",
        emailVerified: true,
        name: "SV VKU",
      },
      NOW,
    );
    expect(oidcVku.verification).toEqual({
      granted: true,
      universityId: vkuId,
      schoolEmail: "sv.vku@vku.udn.vn",
    });

    // 2. Tên miền MICROSOFT đang bật -> Google OIDC giữ UNVERIFIED (v1.0 chỉ đăng nhập Google OIDC)
    const oidcMs = await completeOidcLogin(
      prisma,
      {
        subject: "oidc-dut-ms-1",
        email: "sv.dut@sv1.dut.udn.vn",
        emailVerified: true,
        name: "SV DUT",
      },
      NOW,
    );
    expect(oidcMs.verification).toEqual({ granted: false, reason: "DOMAIN_NOT_LISTED" });

    // 3. Cả GOOGLE lẫn MICROSOFT đang kích hoạt đều khớp điều kiện lọc OTP email trường (ADR-15)
    for (const domainName of ["vku.udn.vn", "sv1.dut.udn.vn"]) {
      const domainRow = await prisma.emailDomain.findFirst({
        where: { domain: domainName, isActive: true, university: { isActive: true } },
        select: { id: true, isActive: true },
      });
      expect(domainRow).not.toBeNull();
    }
  });

  it("API-122 PATCH sửa tenantId, vô hiệu hóa tên miền và rollback nếu ghi audit thất bại", async () => {
    const patch = apiRoute(
      updateAdminEmailDomainEndpoint,
      createUpdateAdminEmailDomainHandler(makeDeps()),
    );

    // Vô hiệu hóa vku.udn.vn -> OIDC và OTP đều ngừng chấp nhận
    const deactivateRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${vkuDomainId}`, {
        method: "PATCH",
        headers: authHeaders(adminCookie, adminCsrf),
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ domainId: vkuDomainId }) },
    );
    expect(deactivateRes.status).toBe(200);

    const oidcAfterDisable = await completeOidcLogin(
      prisma,
      {
        subject: "oidc-vku-after-disable",
        email: "sv.vku2@vku.udn.vn",
        emailVerified: true,
        name: "SV VKU 2",
      },
      NOW,
    );
    expect(oidcAfterDisable.verification).toEqual({ granted: false, reason: "DOMAIN_NOT_LISTED" });

    const disabledVku = await prisma.emailDomain.findUniqueOrThrow({
      where: { id: vkuDomainId },
      select: { isActive: true },
    });
    expect(disabledVku.isActive).toBe(false);

    // Cập nhật tenantId mới rồi kiểm tra rollback nguyên tử khi recordAudit ném lỗi
    const updateTenantRes = await patch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${dutStudentDomainId}`, {
        method: "PATCH",
        headers: authHeaders(adminCookie, adminCsrf),
        body: JSON.stringify({ tenantId: "22222222-3333-4444-5555-666666666666" }),
      }),
      { params: Promise.resolve({ domainId: dutStudentDomainId }) },
    );
    expect(updateTenantRes.status).toBe(200);

    const failingPatch = apiRoute(
      updateAdminEmailDomainEndpoint,
      createUpdateAdminEmailDomainHandler(
        makeDeps(() => Promise.reject(new Error("Simulated audit failure"))),
      ),
    );
    const failedRes = await failingPatch(
      new Request(`${ORIGIN}/api/v1/admin/email-domains/${dutStudentDomainId}`, {
        method: "PATCH",
        headers: authHeaders(adminCookie, adminCsrf),
        body: JSON.stringify({ isActive: false }),
      }),
      { params: Promise.resolve({ domainId: dutStudentDomainId }) },
    );
    expect(failedRes.status).toBe(500);

    const afterRollback = await prisma.emailDomain.findUniqueOrThrow({
      where: { id: dutStudentDomainId },
    });
    expect(afterRollback.isActive).toBe(true);
    expect(afterRollback.tenantId).toBe("22222222-3333-4444-5555-666666666666");
  });

  it("không đặt tên miền đang có sinh viên cho Cán bộ, giảng viên (ADR-57)", async () => {
    const patch = apiRoute(
      updateAdminEmailDomainEndpoint,
      createUpdateAdminEmailDomainHandler(makeDeps()),
    );
    const create = apiRoute(
      createAdminEmailDomainEndpoint,
      createCreateAdminEmailDomainHandler(makeDeps()),
    );
    const row = await prisma.emailDomain.create({
      data: {
        domain: "nham.udn.vn",
        universityId: dutId,
        accountType: "STUDENT",
        provider: "GOOGLE",
      },
    });
    const setType = (body: object) =>
      patch(
        new Request(`${ORIGIN}/api/v1/admin/email-domains/${row.id}`, {
          method: "PATCH",
          headers: authHeaders(adminCookie, adminCsrf),
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ domainId: row.id }) },
      );
    const addUser = (email: string, data: object = {}) =>
      prisma.user.create({
        data: {
          email,
          fullName: "Người dùng thử",
          authProvider: "GOOGLE",
          providerSubject: `sub-${email}`,
          systemRole: "STUDENT",
          verificationStatus: "DOMAIN_VERIFIED",
          ...data,
        },
      });
    // Không tính: tên miền con khác, tài khoản chưa xác minh.
    await addUser("a@sv.nham.udn.vn");
    await addUser("b@nham.udn.vn", { verificationStatus: "UNVERIFIED" });
    const student = await addUser("c@gmail.com", { schoolEmail: "sv.c@nham.udn.vn" });

    const auditCount = audits.length;
    const blocked = await setType({ accountType: "STAFF" });
    expect(blocked.status).toBe(409);
    const error = (await blocked.json()) as ErrorBody;
    expect(error.message).toContain("1 tài khoản sinh viên");
    expect(error.hint).toMatch(/\S/);
    expect(audits).toHaveLength(auditCount);
    expect((await setType({ tenantId: null, provider: "MICROSOFT" })).status).toBe(200);

    // Đổi vai trò người khai nhầm rồi thì đặt được; sửa tiếp tên miền STAFF không kiểm lại.
    await prisma.user.update({ where: { id: student.id }, data: { systemRole: "STAFF" } });
    expect((await setType({ accountType: "STAFF" })).status).toBe(200);
    await addUser("d@nham.udn.vn");
    expect((await setType({ isActive: false })).status).toBe(200);

    await addUser("e@moi.udn.vn");
    const created = await create(
      new Request(`${ORIGIN}/api/v1/admin/email-domains`, {
        method: "POST",
        headers: authHeaders(adminCookie, adminCsrf),
        body: JSON.stringify({
          domain: "moi.udn.vn",
          universityId: dutId,
          accountType: "STAFF",
          provider: "GOOGLE",
        }),
      }),
    );
    expect(created.status).toBe(409);
    expect(await prisma.emailDomain.count({ where: { domain: "moi.udn.vn" } })).toBe(0);
  });
});
