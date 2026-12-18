// Kiểm tra lớp giao thức và nhánh lỗi của API-08, API-15, API-133, API-134 không cần CSDL/Redis.
import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import type { Mailer } from "@ud-nexus/mailer";
import { describe, expect, it, vi } from "vitest";

import { GET as openApiGet } from "@/app/api/v1/openapi.json/route";
import { apiRoute } from "@/lib/api/route";
import type { SchoolEmailOtpStore } from "@/lib/auth/school-email-otp";
import { CSRF_HEADER, SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";
import { TEST_NOW, TEST_ORIGIN } from "@/lib/auth/testing/deps";

import {
  requestSchoolEmailOtpEndpoint,
  updateStudentIdentityEndpoint,
  verifySchoolEmailOtpEndpoint,
} from "./endpoints";
import {
  createRequestSchoolEmailOtpHandler,
  createUpdateStudentIdentityHandler,
  createVerifySchoolEmailOtpHandler,
  type MeDeps,
} from "./handlers";

const noParams = { params: Promise.resolve({}) };
const SESSION_TOKEN = "unit-session-token";
const CSRF_TOKEN = deriveCsrfToken(SESSION_TOKEN);

function fakeSessionPrisma(overrides: Record<string, unknown> = {}): PrismaClient {
  const session = {
    id: "sess-1",
    userId: "user-1",
    tokenHash: hashToken(SESSION_TOKEN),
    csrfSecretHash: hashToken(CSRF_TOKEN),
    idleTimeoutMinutes: null,
    lastSeenAt: TEST_NOW,
    expiresAt: new Date(TEST_NOW.getTime() + 86_400_000),
    absoluteExpiresAt: new Date(TEST_NOW.getTime() + 86_400_000),
    revokedAt: null,
    revokedReason: null,
    ipAddress: null,
    userAgent: null,
    createdAt: TEST_NOW,
    user: {
      id: "user-1",
      email: "sv@gmail.com",
      schoolEmail: null,
      fullName: "Sinh viên Test",
      authProvider: "GOOGLE",
      providerSubject: "sub-1",
      systemRole: "STUDENT",
      universityId: null,
      studentCode: null,
      verificationStatus: "UNVERIFIED",
      verifiedById: null,
      verifiedAt: null,
      accountStatus: "ACTIVE",
      anonRestrictedUntil: null,
      isReadyForTeam: false,
      thinkingAxesPublic: false,
      anonymizedAt: null,
      bio: null,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
      ...overrides,
    },
  };

  return {
    authSession: {
      findUnique: vi.fn().mockResolvedValue(session),
    },
    emailDomain: {
      findFirst: vi.fn().mockResolvedValue({
        universityId: "0194f000-0000-7000-8000-000000000001",
        university: { name: "Trường ĐH Bách khoa" },
      }),
    },
    user: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
  } as unknown as PrismaClient;
}

function fakeOtpStore(overrides: Partial<SchoolEmailOtpStore> = {}): SchoolEmailOtpStore {
  return {
    issueChallenge: vi.fn().mockResolvedValue({ allowed: true }),
    rollbackChallenge: vi.fn().mockResolvedValue(undefined),
    verifyChallenge: vi.fn().mockResolvedValue({ status: "INVALID" }),
    ...overrides,
  };
}

function fakeMailer(overrides: Partial<Mailer> = {}): Mailer {
  return {
    send: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function meDeps(overrides: Partial<MeDeps> = {}): MeDeps {
  return {
    prisma: () => fakeSessionPrisma(),
    otpStore: () => fakeOtpStore(),
    mailer: () => fakeMailer(),
    generateOtpCode: () => "123456",
    now: () => TEST_NOW,
    ...overrides,
  };
}

function authedRequest(path: string, method: "POST" | "PUT", body: unknown, withCsrf = true) {
  return new Request(`${TEST_ORIGIN}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}`,
      ...(withCsrf ? { [CSRF_HEADER]: CSRF_TOKEN } : {}),
    },
    body: JSON.stringify(body),
  });
}

describe("OpenAPI tài liệu hóa các endpoint T-020", () => {
  it("xuất API-08, API-15, API-133, API-134 trong /api/v1/openapi.json", async () => {
    const response = await openApiGet(new Request(`${TEST_ORIGIN}/api/v1/openapi.json`), noParams);
    const doc = (await response.json()) as { paths: Record<string, unknown> };
    expect(doc.paths).toHaveProperty("/api/v1/universities");
    expect(doc.paths).toHaveProperty("/api/v1/me/student-identity");
    expect(doc.paths).toHaveProperty("/api/v1/me/school-email/request-otp");
    expect(doc.paths).toHaveProperty("/api/v1/me/school-email/verify-otp");
  });
});

describe("API-08, API-133, API-134: xác thực phiên, CSRF và đầu vào", () => {
  it("từ chối thiếu cookie hoặc thiếu CSRF", async () => {
    const requestOtp = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(meDeps()),
    );
    const noCookie = await requestOtp(
      new Request(`${TEST_ORIGIN}/api/v1/me/school-email/request-otp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ schoolEmail: "sv@sv1.dut.udn.vn" }),
      }),
      noParams,
    );
    expect(noCookie.status).toBe(401);

    const noCsrf = await requestOtp(
      authedRequest(
        "/api/v1/me/school-email/request-otp",
        "POST",
        { schoolEmail: "sv@sv1.dut.udn.vn" },
        false,
      ),
      noParams,
    );
    expect(noCsrf.status).toBe(403);
    expect(((await noCsrf.json()) as ErrorBody).errorCode).toBe("CSRF_INVALID");
  });

  it("trả 400 VALIDATION_ERROR khi email hoặc mã OTP không đúng định dạng", async () => {
    const verifyOtp = apiRoute(
      verifySchoolEmailOtpEndpoint,
      createVerifySchoolEmailOtpHandler(meDeps()),
    );
    const badCode = await verifyOtp(
      authedRequest("/api/v1/me/school-email/verify-otp", "POST", {
        schoolEmail: "sv@sv1.dut.udn.vn",
        code: "12ab56",
      }),
      noParams,
    );
    expect(badCode.status).toBe(400);
    expect(((await badCode.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");

    const studentIdentity = apiRoute(
      updateStudentIdentityEndpoint,
      createUpdateStudentIdentityHandler(meDeps()),
    );
    const badUuid = await studentIdentity(
      authedRequest("/api/v1/me/student-identity", "PUT", {
        universityId: "not-a-uuid",
        studentCode: "102210001",
      }),
      noParams,
    );
    expect(badUuid.status).toBe(400);
    expect(((await badUuid.json()) as ErrorBody).errorCode).toBe("VALIDATION_ERROR");
  });

  it("request-otp trả 429 RATE_LIMITED kèm Retry-After và rollback OTP khi gửi SMTP lỗi", async () => {
    const rateLimited = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(
        meDeps({
          otpStore: () =>
            fakeOtpStore({
              issueChallenge: vi.fn().mockResolvedValue({ allowed: false, retryAfterSeconds: 42 }),
            }),
        }),
      ),
    );
    const limitedRes = await rateLimited(
      authedRequest("/api/v1/me/school-email/request-otp", "POST", {
        schoolEmail: "sv@sv1.dut.udn.vn",
      }),
      noParams,
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("retry-after")).toBe("42");
    expect(((await limitedRes.json()) as ErrorBody).errorCode).toBe("RATE_LIMITED");

    const rollbackChallenge = vi.fn().mockResolvedValue(undefined);
    const smtpDown = apiRoute(
      requestSchoolEmailOtpEndpoint,
      createRequestSchoolEmailOtpHandler(
        meDeps({
          otpStore: () => fakeOtpStore({ rollbackChallenge }),
          mailer: () => fakeMailer({ send: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")) }),
        }),
      ),
    );
    const smtpRes = await smtpDown(
      authedRequest("/api/v1/me/school-email/request-otp", "POST", {
        schoolEmail: "SV@sv1.dut.udn.vn",
      }),
      noParams,
    );
    expect(smtpRes.status).toBe(503);
    expect(((await smtpRes.json()) as ErrorBody).errorCode).toBe("SERVICE_NOT_READY");
    expect(rollbackChallenge).toHaveBeenCalledWith("user-1", "sv@sv1.dut.udn.vn");

    // Khi cả rollback Redis cũng lỗi, phải ghi log kèm userId (không lộ mã OTP) và vẫn trả 503.
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const rollbackBroken = apiRoute(
        requestSchoolEmailOtpEndpoint,
        createRequestSchoolEmailOtpHandler(
          meDeps({
            generateOtpCode: () => "654321",
            otpStore: () =>
              fakeOtpStore({
                rollbackChallenge: vi.fn().mockRejectedValue(new Error("REDIS_DOWN")),
              }),
            mailer: () =>
              fakeMailer({ send: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")) }),
          }),
        ),
      );
      const brokenRes = await rollbackBroken(
        authedRequest("/api/v1/me/school-email/request-otp", "POST", {
          schoolEmail: "sv@sv1.dut.udn.vn",
        }),
        noParams,
      );
      expect(brokenRes.status).toBe(503);
      const loggedLines = errorSpy.mock.calls.map((args) => String(args[0])).join("\n");
      // T-082: log chỉ ghi tên lỗi và correlationId; không ghi ID người dùng thô hay thông điệp lỗi.
      expect(loggedLines).toContain("Không hoàn tác được trạng thái OTP");
      expect(loggedLines).toContain('"correlationId"');
      expect(loggedLines).not.toContain("user-1");
      expect(loggedLines).not.toContain("REDIS_DOWN");
      expect(loggedLines).not.toContain("654321");
    } finally {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });

  it("verify-otp ánh xạ đúng OTP_INVALID_OR_EXPIRED và OTP_MAX_ATTEMPTS", async () => {
    const expired = apiRoute(
      verifySchoolEmailOtpEndpoint,
      createVerifySchoolEmailOtpHandler(
        meDeps({
          otpStore: () =>
            fakeOtpStore({ verifyChallenge: vi.fn().mockResolvedValue({ status: "EXPIRED" }) }),
        }),
      ),
    );
    const expiredRes = await expired(
      authedRequest("/api/v1/me/school-email/verify-otp", "POST", {
        schoolEmail: "sv@sv1.dut.udn.vn",
        code: "123456",
      }),
      noParams,
    );
    expect(expiredRes.status).toBe(400);
    expect(((await expiredRes.json()) as ErrorBody).errorCode).toBe("OTP_INVALID_OR_EXPIRED");

    const maxAttempts = apiRoute(
      verifySchoolEmailOtpEndpoint,
      createVerifySchoolEmailOtpHandler(
        meDeps({
          otpStore: () =>
            fakeOtpStore({
              verifyChallenge: vi.fn().mockResolvedValue({ status: "MAX_ATTEMPTS" }),
            }),
        }),
      ),
    );
    const maxRes = await maxAttempts(
      authedRequest("/api/v1/me/school-email/verify-otp", "POST", {
        schoolEmail: "sv@sv1.dut.udn.vn",
        code: "123456",
      }),
      noParams,
    );
    expect(maxRes.status).toBe(400);
    expect(((await maxRes.json()) as ErrorBody).errorCode).toBe("OTP_MAX_ATTEMPTS");
  });
});
