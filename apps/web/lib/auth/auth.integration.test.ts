// Test tích hợp T-013 trên PostgreSQL thật: callback OIDC tạo tài khoản và phiên, cấp huy hiệu theo
// QT1, ghi consent_records theo QT12. Cần DATABASE_URL (xem vitest.integration.config.ts).
import { CONSENT_POLICY_VERSION, type ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";

import { googleStartUrl, safeReturnTo } from "@/components/login/login-logic";

import { createConsentsEndpoint, oidcCallbackEndpoint, oidcStartEndpoint } from "./endpoints";
import {
  createConsentsHandler,
  createOidcCallbackHandler,
  createOidcStartHandler,
} from "./handlers";
import { completeOidcLogin, type VerifiedOidcIdentity } from "./oidc-login";
import {
  OIDC_TRANSACTION_COOKIE,
  decodeOidcTransaction,
  encodeOidcTransaction,
} from "./oidc-transaction";
import { createSession, deriveCsrfToken, hashToken } from "./session";
import {
  TEST_CHECKS,
  TEST_NOW,
  TEST_ORIGIN,
  TEST_TRANSACTION_KEY,
  createFakeProvider,
  testDeps,
} from "./testing/deps";

let db: TestDatabase;
let prisma: PrismaClient;
let vkuId: string;
let dutId: string;

beforeAll(async () => {
  db = await createTestDatabase("it_t013");
  prisma = db.prisma;
  const vku = await prisma.university.create({
    data: { code: "VKU", name: "Trường ĐH CNTT&TT Việt - Hàn" },
  });
  const dut = await prisma.university.create({
    data: { code: "DUT", name: "Trường ĐH Bách khoa" },
  });
  const closed = await prisma.university.create({
    data: { code: "OLD", name: "Trường đã ngừng", isActive: false },
  });
  vkuId = vku.id;
  dutId = dut.id;
  await prisma.emailDomain.createMany({
    data: [
      { universityId: vku.id, domain: "vku.udn.vn", accountType: "STUDENT", provider: "GOOGLE" },
      {
        universityId: dut.id,
        domain: "sv.dut.udn.vn",
        accountType: "STUDENT",
        provider: "MICROSOFT",
      },
      {
        universityId: vku.id,
        domain: "tat.udn.vn",
        accountType: "STUDENT",
        provider: "GOOGLE",
        isActive: false,
      },
      { universityId: closed.id, domain: "old.udn.vn", accountType: "STUDENT", provider: "GOOGLE" },
    ],
  });
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

let subjectCounter = 0;
function identity(
  email: string,
  overrides: Partial<VerifiedOidcIdentity> = {},
): VerifiedOidcIdentity {
  subjectCounter += 1;
  return {
    subject: `google-${subjectCounter}`,
    email,
    emailVerified: true,
    name: `Người dùng ${subjectCounter}`,
    ...overrides,
  };
}

describe("completeOidcLogin (QT1)", () => {
  it("email Google Workspace đúng tên miền: DOMAIN_VERIFIED, gắn trường và school_email", async () => {
    const result = await completeOidcLogin(prisma, identity("sv.a@vku.udn.vn"), TEST_NOW);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: result.userId } });

    expect(result.isNewUser).toBe(true);
    expect(user).toMatchObject({
      email: "sv.a@vku.udn.vn",
      schoolEmail: "sv.a@vku.udn.vn",
      universityId: vkuId,
      verificationStatus: "DOMAIN_VERIFIED",
      verifiedAt: TEST_NOW,
      systemRole: "STUDENT",
      authProvider: "GOOGLE",
    });
  });

  it.each([
    ["Gmail cá nhân", "sv.b@gmail.com"],
    ["tên miền Microsoft 365 (xác minh qua OTP theo ADR-15)", "sv.ms@sv.dut.udn.vn"],
    ["tên miền đã tắt", "sv.c@tat.udn.vn"],
    ["tên miền của trường đã ngừng", "sv.d@old.udn.vn"],
  ])("%s: tạo tài khoản UNVERIFIED, không cấp huy hiệu", async (_case, email) => {
    const result = await completeOidcLogin(prisma, identity(email), TEST_NOW);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: result.userId } });

    expect(user).toMatchObject({
      verificationStatus: "UNVERIFIED",
      schoolEmail: null,
      universityId: null,
      verifiedAt: null,
    });
  });

  it("email cán bộ dùng Google Workspace: vào thẳng vai trò STAFF, có nhật ký (ADR-57)", async () => {
    await prisma.emailDomain.create({
      data: {
        universityId: vkuId,
        domain: "canbo.vku.udn.vn",
        accountType: "STAFF",
        provider: "GOOGLE",
      },
    });
    const lecturer = identity("gv.a@canbo.vku.udn.vn");
    const result = await completeOidcLogin(prisma, lecturer, TEST_NOW);

    expect(result.systemRole).toBe("STAFF");
    expect(
      await prisma.auditLog.count({
        where: { targetId: result.userId, action: "SYSTEM_ROLE_CHANGED" },
      }),
    ).toBe(1);

    // Quản trị viên thu hồi thì lần đăng nhập sau không tự cấp lại.
    await prisma.user.update({ where: { id: result.userId }, data: { systemRole: "STUDENT" } });
    expect((await completeOidcLogin(prisma, lecturer, TEST_NOW)).systemRole).toBe("STUDENT");
  });

  it("đăng nhập lại không tạo tài khoản mới và không hạ huy hiệu", async () => {
    const first = identity("sv.e@vku.udn.vn");
    const created = await completeOidcLogin(prisma, first, TEST_NOW);
    const again = await completeOidcLogin(prisma, first, new Date(TEST_NOW.getTime() + 60_000));
    const user = await prisma.user.findUniqueOrThrow({ where: { id: created.userId } });

    expect(again).toMatchObject({ userId: created.userId, isNewUser: false });
    expect(user.verificationStatus).toBe("DOMAIN_VERIFIED");
    expect(user.verifiedAt).toEqual(TEST_NOW);
  });

  it("tài khoản UNVERIFIED đã khai báo trường khác thì không tự đổi trường", async () => {
    const google = identity("sv.f@vku.udn.vn");
    await prisma.user.create({
      data: {
        email: google.email,
        fullName: "Đã khai báo DUT",
        authProvider: "GOOGLE",
        providerSubject: google.subject,
        verificationStatus: "UNVERIFIED",
        universityId: dutId,
        studentCode: "102200001",
      },
    });

    const result = await completeOidcLogin(prisma, google, TEST_NOW);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: result.userId } });

    expect(result.verification).toEqual({ granted: false, reason: "UNIVERSITY_MISMATCH" });
    expect(user).toMatchObject({ verificationStatus: "UNVERIFIED", universityId: dutId });
  });

  it("email trường đã xác minh cho tài khoản khác thì vẫn đăng nhập được nhưng không cấp huy hiệu", async () => {
    await prisma.user.create({
      data: {
        email: "ca-nhan@gmail.com",
        schoolEmail: "sv.g@vku.udn.vn",
        fullName: "Đã xác minh OTP",
        authProvider: "GOOGLE",
        providerSubject: "google-otp-owner",
        verificationStatus: "DOMAIN_VERIFIED",
        universityId: vkuId,
      },
    });

    const result = await completeOidcLogin(prisma, identity("sv.g@vku.udn.vn"), TEST_NOW);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: result.userId } });

    expect(result.verification).toEqual({ granted: false, reason: "SCHOOL_EMAIL_TAKEN" });
    expect(user).toMatchObject({ verificationStatus: "UNVERIFIED", schoolEmail: null });
  });

  it("hai lần đăng nhập đầu tiên đồng thời cùng sub chỉ tạo một tài khoản (thử lại khi P2002)", async () => {
    const google = identity("dong.thoi@vku.udn.vn");

    const results = await Promise.all([
      completeOidcLogin(prisma, google, TEST_NOW),
      completeOidcLogin(prisma, google, TEST_NOW),
    ]);

    expect(results[0].userId).toBe(results[1].userId);
    expect(await prisma.user.count({ where: { providerSubject: google.subject } })).toBe(1);
  });

  it("email đã thuộc tài khoản Google khác (sub khác) trả 409 CONFLICT", async () => {
    await completeOidcLogin(prisma, identity("trung@gmail.com"), TEST_NOW);

    await expect(
      completeOidcLogin(prisma, identity("trung@gmail.com"), TEST_NOW),
    ).rejects.toMatchObject({ errorCode: "CONFLICT" });
  });
});

describe("GET /api/v1/auth/oidc/google/callback (API-02) với CSDL", () => {
  function callback(fake: ReturnType<typeof createFakeProvider>) {
    return apiRoute(
      oidcCallbackEndpoint,
      createOidcCallbackHandler(testDeps({ prisma: () => prisma, provider: () => fake.provider })),
    );
  }

  function request(returnTo = "/competitions/abc") {
    const cookie = encodeOidcTransaction(
      { ...TEST_CHECKS, provider: "google", returnTo, startedAt: TEST_NOW.getTime() },
      TEST_TRANSACTION_KEY,
    );
    return new Request(
      `${TEST_ORIGIN}/api/v1/auth/oidc/google/callback?code=c&state=${TEST_CHECKS.state}`,
      { headers: { cookie: `${OIDC_TRANSACTION_COOKIE}=${cookie}`, "user-agent": "vitest" } },
    );
  }

  const context = { params: Promise.resolve({ provider: "google" }) };

  it("trình duyệt về trang đăng nhập nếu email đã gắn với tài khoản khác; thử lại vẫn về đúng đích", async () => {
    await completeOidcLogin(prisma, identity("duplicate@gmail.com"), TEST_NOW);
    const req = request();
    req.headers.set("sec-fetch-mode", "navigate");
    const response = await callback(createFakeProvider(identity("duplicate@gmail.com")))(
      req,
      context,
    );
    expect(response.status).toBe(302);
    const location = response.headers.get("location") ?? "";
    expect(location).toBe(`${TEST_ORIGIN}/login?error=conflict&returnTo=%2Fcompetitions%2Fabc`);

    // Trang đăng nhập dựng địa chỉ thử lại từ returnTo trên URL, như nút "Thử lại".
    const returnTo = safeReturnTo(new URL(location).searchParams.get("returnTo") ?? undefined);
    const google = identity("sv.thu.lai@vku.udn.vn");
    const fake = createFakeProvider(google);
    const start = apiRoute(
      oidcStartEndpoint,
      createOidcStartHandler(testDeps({ prisma: () => prisma, provider: () => fake.provider })),
    );
    const started = await start(
      new Request(new URL(googleStartUrl(returnTo), TEST_ORIGIN)),
      context,
    );
    const cookie = started.headers.getSetCookie()[0]?.split(";")[0] ?? "";
    const transaction = decodeOidcTransaction(
      cookie.slice(`${OIDC_TRANSACTION_COOKIE}=`.length),
      TEST_NOW,
      TEST_TRANSACTION_KEY,
    );
    const retried = await callback(fake)(
      new Request(
        `${TEST_ORIGIN}/api/v1/auth/oidc/google/callback?code=c&state=${transaction?.state}`,
        { headers: { cookie } },
      ),
      context,
    );
    expect(retried.headers.get("location")).toBe(
      `${TEST_ORIGIN}/login?step=consent&returnTo=%2Fcompetitions%2Fabc`,
    );
  });

  it("lần đầu: tạo phiên, đặt cookie ud_session và chuyển tới màn hình chấp thuận", async () => {
    const fake = createFakeProvider(identity("sv.h@vku.udn.vn"));

    const response = await callback(fake)(request(), context);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `${TEST_ORIGIN}/login?step=consent&returnTo=%2Fcompetitions%2Fabc`,
    );
    const cookies = response.headers.getSetCookie();
    expect(cookies).toContainEqual(expect.stringMatching(/^ud_oidc=; .*Max-Age=0/));
    const sessionCookie = cookies.find((cookie) => cookie.startsWith("ud_session="));
    expect(sessionCookie).toMatch(/; Path=\/; Expires=.+; HttpOnly; SameSite=Lax$/);

    const token = sessionCookie?.split(";")[0]?.slice("ud_session=".length) ?? "";
    const session = await prisma.authSession.findUniqueOrThrow({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    expect(session.user.email).toBe("sv.h@vku.udn.vn");
    expect(session.user.verificationStatus).toBe("DOMAIN_VERIFIED");
    expect(session).toMatchObject({
      csrfSecretHash: hashToken(deriveCsrfToken(token)),
      idleTimeoutMinutes: null,
      lastSeenAt: TEST_NOW,
      userAgent: "vitest",
      revokedAt: null,
    });
    // CSDL không giữ token gốc.
    expect(JSON.stringify(session)).not.toContain(token);
    // Cookie sống tới trần tuyệt đối (30 ngày), không phải hạn trượt 7 ngày.
    expect(sessionCookie).toContain(`Expires=${session.absoluteExpiresAt.toUTCString()};`);
    expect(session.absoluteExpiresAt.getTime()).toBeGreaterThan(session.expiresAt.getTime());
  });

  it("đã đồng ý điều khoản hiện hành: chuyển thẳng về returnTo", async () => {
    const google = identity("sv.i@vku.udn.vn");
    const { userId } = await completeOidcLogin(prisma, google, TEST_NOW);
    await prisma.consentRecord.create({
      data: {
        userId,
        purpose: "CORE_PROCESSING",
        policyVersion: CONSENT_POLICY_VERSION,
        grantedAt: TEST_NOW,
      },
    });

    const response = await callback(createFakeProvider(google))(request("/teams"), context);

    expect(response.headers.get("location")).toBe(`${TEST_ORIGIN}/teams`);
  });

  it("tài khoản SUSPENDED vẫn đăng nhập được (phiên hạn chế do hàm bảo vệ áp, QT1)", async () => {
    const google = identity("bi.khoa@gmail.com");
    const { userId } = await completeOidcLogin(prisma, google, TEST_NOW);
    await prisma.user.update({ where: { id: userId }, data: { accountStatus: "SUSPENDED" } });

    const response = await callback(createFakeProvider(google))(request(), context);

    expect(response.status).toBe(302);
    expect(await prisma.authSession.count({ where: { userId } })).toBe(1);
    // Chưa chấp thuận nhưng không đưa tới màn hình chấp thuận: API-03 sẽ trả 403 và kẹt ở đó.
    expect(response.headers.get("location")).toBe(`${TEST_ORIGIN}/competitions/abc`);
  });

  it("email_verified = false dù đúng tên miền: trả 400, tài khoản cũ vẫn UNVERIFIED, không tạo phiên", async () => {
    const google = identity("chua.xac.minh@vku.udn.vn");
    const existing = await prisma.user.create({
      data: {
        email: google.email,
        fullName: "Chưa xác minh",
        authProvider: "GOOGLE",
        providerSubject: google.subject,
        verificationStatus: "UNVERIFIED",
      },
    });
    const usersBefore = await prisma.user.count();

    const response = await callback(createFakeProvider({ ...google, emailVerified: false }))(
      request(),
      context,
    );

    expect(response.status).toBe(400);
    expect(((await response.json()) as ErrorBody).errorCode).toBe("EMAIL_NOT_VERIFIED_BY_PROVIDER");
    expect(await prisma.user.findUniqueOrThrow({ where: { id: existing.id } })).toEqual(existing);
    expect(await prisma.user.count()).toBe(usersBefore);
    expect(await prisma.authSession.count({ where: { userId: existing.id } })).toBe(0);
  });
});

describe("POST /api/v1/auth/consents (API-03)", () => {
  const consents = apiRoute(
    createConsentsEndpoint,
    createConsentsHandler(testDeps({ prisma: () => prisma })),
  );

  async function loggedIn(email: string) {
    const { userId, systemRole } = await completeOidcLogin(prisma, identity(email), TEST_NOW);
    const { token } = await createSession(prisma, {
      userId,
      systemRole,
      userAgent: null,
      now: TEST_NOW,
    });
    return { userId, token, csrf: deriveCsrfToken(token) };
  }

  function post(body: unknown, auth?: { token: string; csrf?: string }) {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (auth !== undefined) headers.cookie = `ud_session=${auth.token}`;
    if (auth?.csrf !== undefined) headers["x-csrf-token"] = auth.csrf;
    return consents(
      new Request(`${TEST_ORIGIN}/api/v1/auth/consents`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
    );
  }

  const validBody = {
    purposes: ["CORE_PROCESSING", "STUDENT_CODE"],
    termsVersion: CONSENT_POLICY_VERSION,
  };

  async function errorCode(response: Response) {
    return ((await response.json()) as ErrorBody).errorCode;
  }

  it("ghi consent_records theo từng mục đích và trả 201", async () => {
    const user = await loggedIn("dong.y@gmail.com");

    const response = await post(validBody, user);

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      consents: [
        {
          purpose: "CORE_PROCESSING",
          termsVersion: CONSENT_POLICY_VERSION,
          grantedAt: TEST_NOW.toISOString(),
        },
        {
          purpose: "STUDENT_CODE",
          termsVersion: CONSENT_POLICY_VERSION,
          grantedAt: TEST_NOW.toISOString(),
        },
      ],
    });
    expect(await prisma.consentRecord.count({ where: { userId: user.userId } })).toBe(2);
  });

  it("gửi lại không tạo bản ghi trùng; mục đích đã rút được cấp lại", async () => {
    const user = await loggedIn("gui.lai@gmail.com");
    await post(validBody, user);
    await prisma.consentRecord.updateMany({
      where: { userId: user.userId, purpose: "STUDENT_CODE" },
      data: { withdrawnAt: TEST_NOW },
    });

    const response = await post(validBody, user);

    expect(response.status).toBe(201);
    const records = await prisma.consentRecord.findMany({ where: { userId: user.userId } });
    expect(records).toHaveLength(2);
    expect(records.every((record) => record.withdrawnAt === null)).toBe(true);
  });

  it("chưa đăng nhập trả 401 UNAUTHENTICATED", async () => {
    const response = await post(validBody);
    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe("UNAUTHENTICATED");
  });

  it("thiếu hoặc sai X-CSRF-Token trả 403 CSRF_INVALID, không ghi gì", async () => {
    const user = await loggedIn("csrf@gmail.com");

    for (const csrf of [undefined, deriveCsrfToken("token-khac")]) {
      const response = await post(validBody, { token: user.token, csrf });
      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe("CSRF_INVALID");
    }
    expect(await prisma.consentRecord.count({ where: { userId: user.userId } })).toBe(0);
  });

  it("phiên đã thu hồi hoặc hết hạn trả 401", async () => {
    const user = await loggedIn("het.han@gmail.com");
    await prisma.authSession.updateMany({
      where: { userId: user.userId },
      data: { revokedAt: TEST_NOW, revokedReason: "LOGOUT" },
    });

    const response = await post(validBody, user);
    expect(response.status).toBe(401);
  });

  it("tài khoản SUSPENDED trả 403 ACCOUNT_SUSPENDED", async () => {
    const user = await loggedIn("suspended@gmail.com");
    await prisma.user.update({ where: { id: user.userId }, data: { accountStatus: "SUSPENDED" } });

    const response = await post(validBody, user);
    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("ACCOUNT_SUSPENDED");
  });

  it.each([
    ["mục đích lạ", { purposes: ["MARKETING"], termsVersion: CONSENT_POLICY_VERSION }],
    ["danh sách rỗng", { purposes: [], termsVersion: CONSENT_POLICY_VERSION }],
    ["phiên bản điều khoản cũ", { purposes: ["CORE_PROCESSING"], termsVersion: "2025.01" }],
  ])("%s trả 400 VALIDATION_ERROR", async (_case, body) => {
    const user = await loggedIn(`sai.${subjectCounter}@gmail.com`);
    const response = await post(body, user);
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("VALIDATION_ERROR");
  });
});
